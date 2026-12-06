import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { parseCardPictureFileName } from "@shared/cardPictures";
import * as m from "@shared/i18n/messages.generated";
import { SHARE_BODY_CSP, SHARE_PAGE_CSP } from "@shared/plugins/containment";
import {
  bodyDocument,
  bodyNamesPicture,
  cardPage,
  indexPage,
  notFoundPage,
  type SharedCardRow,
  type SharedMessage,
  type SharedReport,
  type SharedSection,
  type SharedTask,
  taskPage,
} from "./sharePage";
import type { ShareLinkRecord, ShareStore } from "./shareStore";

/**
 * The share page's listener (docs/share-links.md): loopback only, read-only,
 * answering `/s/<key>/` and the paths under it for a link that is kept and
 * not ended. Everything else - a removed, ended, wrong or malformed key, a
 * task or card outside the link, a picture its card does not name - gets
 * the same 404, and nothing here logs a request, so a key never reaches a
 * log. It reads the cards and tasks as they stand on every request, so a
 * project link shows new cards as they come.
 *
 * Anyone holding a link can ask for its pages as often as they like, so the
 * lists - the front page and a task's page - read only row facts, with no
 * card body and no composed task record; a card's body is read only for its
 * own page, its body and its pictures, after its row says it is in the link.
 */

/** A card's own facts a link's lists show, with no body. */
export type SharedCardHead = SharedCardRow & {
  taskId?: string;
  author: "crewmate" | "firstmate" | "host";
};

/** A card as its own page shows it, with its body. */
export type SharedCard = SharedCardHead & { body: string };

/** The reads a link's pages are built from, each the store's own as it stands. */
export type ShareReads = {
  project: (projectId: string) => { id: string; key: string; name: string } | undefined;
  /** The project's tasks, most recently changed first, from their rows alone. */
  tasks: (projectId: string) => (SharedTask & { projectId: string | null })[];
  /** One task, from its row alone. */
  task: (taskId: string) => (SharedTask & { projectId: string | null }) | undefined;
  /** A task's cards, newest first, with no body. */
  cardHeads: (taskId: string) => SharedCardHead[];
  /** One card, with no body. */
  cardHead: (cardId: string) => SharedCardHead | undefined;
  /** One card with its body, as its newest version shows it. */
  card: (cardId: string) => SharedCard | undefined;
  thread: (cardId: string) => SharedMessage[];
  reports: (taskId: string) => SharedReport[];
  /** A verified card picture's bytes, by its minted name. */
  picture: (name: string) => Promise<Buffer | undefined>;
};

const KEY_PATH = /^\/s\/([A-Za-z0-9_-]{43})(\/.*)?$/;

type Found = { key: string; link: ShareLinkRecord; rest: string };

export type ShareServerOptions = {
  store: Pick<ShareStore, "byKey" | "noteOpen">;
  reads: ShareReads;
  now: () => number;
  /** A link's page was opened (its count changed). */
  opened?: (id: string) => void;
};

export class ShareServer {
  private server: Server | undefined;
  private listening: number | undefined;

  constructor(private readonly options: ShareServerOptions) {}

  /** The port it answers on, while it listens. */
  get port(): number | undefined {
    return this.listening;
  }

  /**
   * Listens on loopback at `port`, or at a port the system picks when another
   * program holds it; answers the port it took.
   */
  async listen(port: number): Promise<number> {
    if (this.listening !== undefined) return this.listening;
    const server = createServer((request, response) => {
      void this.answer(request, response).catch(() => {
        if (!response.headersSent) send(response, request, 500, "text/plain", "");
        else response.destroy();
      });
    });
    server.requestTimeout = 10_000;
    server.headersTimeout = 10_000;
    const bound = await bind(server, port).catch((error: NodeJS.ErrnoException) =>
      error.code === "EADDRINUSE" && port !== 0 ? bind(server, 0) : Promise.reject(error),
    );
    this.server = server;
    this.listening = bound;
    return bound;
  }

  close(): void {
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = undefined;
    this.listening = undefined;
  }

  private find(url: string | undefined): Found | undefined {
    const path = (url ?? "").split(/[?#]/, 1)[0] ?? "";
    const match = KEY_PATH.exec(path);
    if (!match?.[1]) return undefined;
    const link = this.options.store.byKey(match[1]);
    if (!link) return undefined;
    if (link.endsAt !== null && this.options.now() >= link.endsAt) return undefined;
    return { key: match[1], link, rest: match[2] ?? "" };
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return send(response, request, 405, "text/plain", "");
    }
    const found = this.find(request.url);
    if (!found) return notFound(response, request);
    const { key, link, rest } = found;
    if (rest === "") {
      // The front page's own address ends in a slash, so its relative links resolve under it.
      response.writeHead(301, { Location: `${key}/`, "Cache-Control": "no-store" });
      return void response.end();
    }
    if (rest === "/") {
      if (request.method === "GET") {
        this.options.store.noteOpen(link.id, this.options.now());
        this.options.opened?.(link.id);
      }
      return page(response, request, this.index(link));
    }
    const parts = rest.slice(1).split("/").map(decodeSegment);
    if (parts.some((part) => part === undefined)) return notFound(response, request);
    const [kind, id, name] = parts as string[];
    if (!id || (name !== undefined && kind !== "p") || parts.length > 3)
      return notFound(response, request);
    if (kind === "t" && parts.length === 2) {
      const shown = this.taskPage(link, id);
      return shown ? page(response, request, shown) : notFound(response, request);
    }
    if (link.depth === "titles") return notFound(response, request);
    const card = this.cardInLink(link, id);
    if (!card) return notFound(response, request);
    if (kind === "c" && parts.length === 2) {
      const task = card.taskId ? this.options.reads.task(card.taskId) : undefined;
      return page(
        response,
        request,
        cardPage({
          forWhom: link.forWhom,
          card,
          ...(task ? { task } : {}),
          thread: link.depth === "thread" ? this.options.reads.thread(card.id) : undefined,
        }),
      );
    }
    if (kind === "b" && parts.length === 2) {
      return send(
        response,
        request,
        200,
        "text/html; charset=utf-8",
        bodyDocument({ cardId: card.id, title: card.title, body: card.body }),
        SHARE_BODY_CSP,
      );
    }
    if (kind === "p" && name !== undefined) {
      const picture = parseCardPictureFileName(name);
      if (!picture || !bodyNamesPicture(card.body, name)) return notFound(response, request);
      const bytes = await this.options.reads.picture(name);
      if (!bytes) return notFound(response, request);
      return send(response, request, 200, picture.contentType, bytes);
    }
    return notFound(response, request);
  }

  /** Whether a task belongs to the link, and the cards of it the link shows. */
  private cardsOfTask(link: ShareLinkRecord, taskId: string): SharedCardRow[] | undefined {
    const { reads } = this.options;
    if (link.scope.kind === "project") {
      const task = reads.task(taskId);
      if (!task || task.projectId !== link.scope.projectId) return undefined;
      return this.projectCards(taskId);
    }
    const picked = link.scope.cards
      .map((id) => reads.cardHead(id))
      .filter((card): card is SharedCardHead => card?.taskId === taskId);
    return picked.length > 0 ? picked.map(row) : undefined;
  }

  /** A project task's cards a link shows: the crew's and the first mate's, never the app's own notices. */
  private projectCards(taskId: string): SharedCardRow[] {
    return this.options.reads
      .cardHeads(taskId)
      .filter((card) => card.author !== "host")
      .map(row);
  }

  private cardInLink(link: ShareLinkRecord, cardId: string): SharedCard | undefined {
    const { reads } = this.options;
    if (link.scope.kind === "cards") {
      return link.scope.cards.includes(cardId) ? reads.card(cardId) : undefined;
    }
    const head = reads.cardHead(cardId);
    if (!head?.taskId || head.author === "host") return undefined;
    if (reads.task(head.taskId)?.projectId !== link.scope.projectId) return undefined;
    return reads.card(cardId);
  }

  private index(link: ShareLinkRecord): string {
    const { reads } = this.options;
    if (link.scope.kind === "project") {
      const project = reads.project(link.scope.projectId);
      const sections: SharedSection[] = reads
        .tasks(link.scope.projectId)
        .map((task) => ({ task, cards: this.projectCards(task.id) }));
      return indexPage({
        title: project?.name ?? "",
        forWhom: link.forWhom,
        depth: link.depth,
        sections,
        project: true,
      });
    }
    const cards = link.scope.cards
      .map((id) => reads.cardHead(id))
      .filter((card): card is SharedCardHead => card !== undefined);
    const sections: SharedSection[] = [];
    for (const card of cards) {
      const task = card.taskId ? reads.task(card.taskId) : undefined;
      const section = sections.find((entry) => entry.task?.id === task?.id);
      if (section) section.cards.push(row(card));
      else sections.push({ ...(task ? { task } : {}), cards: [row(card)] });
    }
    return indexPage({
      title: m.sharePickedTitle({ count: cards.length }),
      forWhom: link.forWhom,
      depth: link.depth,
      sections,
      project: false,
    });
  }

  private taskPage(link: ShareLinkRecord, taskId: string): string | undefined {
    const cards = this.cardsOfTask(link, taskId);
    const task = this.options.reads.task(taskId);
    if (!cards || !task) return undefined;
    return taskPage({
      forWhom: link.forWhom,
      depth: link.depth,
      task,
      cards,
      reports: link.depth === "thread" ? this.options.reads.reports(taskId) : undefined,
    });
  }
}

function row(card: SharedCardHead): SharedCardRow {
  return { id: card.id, title: card.title, open: card.open, at: card.at };
}

function decodeSegment(segment: string): string | undefined {
  try {
    const decoded = decodeURIComponent(segment);
    return decoded === "" || decoded.includes("/") ? undefined : decoded;
  } catch {
    return undefined;
  }
}

function bind(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const failed = (error: Error) => reject(error);
    server.once("error", failed);
    server.listen({ host: "127.0.0.1", port }, () => {
      server.off("error", failed);
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function send(
  response: ServerResponse,
  request: IncomingMessage,
  status: number,
  contentType: string,
  body: string | Buffer,
  csp = SHARE_PAGE_CSP,
): void {
  response.writeHead(status, {
    "Content-Type": contentType,
    "Content-Security-Policy": csp,
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  });
  response.end(request.method === "HEAD" ? undefined : body);
}

function page(response: ServerResponse, request: IncomingMessage, html: string): void {
  send(response, request, 200, "text/html; charset=utf-8", html);
}

function notFound(response: ServerResponse, request: IncomingMessage): void {
  send(response, request, 404, "text/html; charset=utf-8", notFoundPage());
}
