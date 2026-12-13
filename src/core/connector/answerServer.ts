import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { parseCardPictureFileName } from "@shared/cardPictures";
import {
  ANSWER_PAGE_CSP,
  cardPage,
  FIELD,
  indexPage,
  type Notice,
  notFoundPage,
  pictureNamesOf,
  sentPage,
} from "./answerPage";
import type { Card, ConnectorTools } from "./connectorTools";
import { ToolConflict } from "./connectorTools";
import { ConnectorGrantRefused, ConnectorOutOfScope, ConnectorWindowOnly } from "./grants";
import type { ConnectorStore } from "./store";
import { askedOf, type GivenAnswer } from "./windowAnswers";

/**
 * A client's answer page listener (docs/connector.md, "A client's answer
 * page"): loopback only, answering `/a/<key>/` and the paths under it for a
 * key a connected, unpaused client holds. Everything else - a key never made,
 * replaced, ended or malformed, a card outside the client's project, a
 * picture its card does not name - gets the same 404, and nothing here logs a
 * request, so a key never reaches a log.
 *
 * It holds no rule of its own about what a client may read or press: every
 * read and every press is the client's own tool call (`answerCards`,
 * `card_media`, `choose`), so the limit is enforced where the connector
 * enforces it for a program.
 */

const KEY_PATH = /^\/a\/([A-Za-z0-9_-]{43})(\/.*)?$/;
/** The most a press may carry: a form's answers and words, never a file. */
const FORM_MAX_BYTES = 64 * 1024;

export type AnswerServerOptions = {
  store: Pick<ConnectorStore, "byAnswerKey">;
  tools: Pick<ConnectorTools, "answerCards" | "call">;
  /** The app's own look, handed over by the host (the core imports no renderer file). */
  style: () => string;
};

export class AnswerServer {
  private server: Server | undefined;
  private listening: number | undefined;
  private starting: Promise<number> | undefined;
  private epoch = 0;

  constructor(private readonly options: AnswerServerOptions) {}

  /** The port it answers on, while it listens. */
  get port(): number | undefined {
    return this.listening;
  }

  /**
   * Listens on loopback at `port`, or at a port the system picks when another
   * program holds it, unless `fixed`: a public address names `port`, so a
   * different one would send the client's key to whatever holds that port.
   * Calls made while a start is under way share it.
   */
  listen(port: number, fixed = false): Promise<number> {
    if (this.listening !== undefined) return Promise.resolve(this.listening);
    this.starting ??= this.start(port, fixed).finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  private async start(port: number, fixed: boolean): Promise<number> {
    const epoch = this.epoch;
    const server = createServer((request, response) => {
      void this.answer(request, response).catch(() => {
        if (!response.headersSent) send(response, request, 500, "text/plain", "");
        else response.destroy();
      });
    });
    server.requestTimeout = 10_000;
    server.headersTimeout = 10_000;
    const bound = await bind(server, port).catch((error: NodeJS.ErrnoException) =>
      error.code === "EADDRINUSE" && port !== 0 && !fixed ? bind(server, 0) : Promise.reject(error),
    );
    if (epoch !== this.epoch) {
      server.close();
      throw new Error("closed while starting");
    }
    this.server = server;
    this.listening = bound;
    return bound;
  }

  close(): void {
    // A start still binding sees the new epoch and closes what it bound.
    this.epoch += 1;
    this.starting = undefined;
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = undefined;
    this.listening = undefined;
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = (request.url ?? "").split(/[?#]/, 1)[0] ?? "";
    const match = KEY_PATH.exec(path);
    const service = match?.[1] ? this.options.store.byAnswerKey(match[1]) : undefined;
    if (!match?.[1] || !service) return notFound(response, request);
    const key = match[1];
    const rest = match[2] ?? "";
    if (rest === "") {
      // The front page's own address ends in a slash, so its relative links resolve under it.
      response.writeHead(301, { Location: `${key}/`, "Cache-Control": "no-store" });
      return void response.end();
    }
    const style = this.options.style();
    const read = request.method === "GET" || request.method === "HEAD";
    if (rest === "/") {
      if (!read) return send(response, request, 405, "text/plain", "");
      const cards = (await this.options.tools.answerCards(service)) ?? [];
      return page(response, request, 200, indexPage(cards, style));
    }
    const parts = rest.slice(1).split("/").map(decodeSegment);
    if (parts.some((part) => part === undefined)) return notFound(response, request);
    const [kind, id, name] = parts as (string | undefined)[];
    if (!id || parts.length > 3) return notFound(response, request);
    const cards = (await this.options.tools.answerCards(service)) ?? [];
    const card = cards.find((one) => one.id === id);
    if (!card) return notFound(response, request);
    if (kind === "c" && parts.length === 2) {
      if (read) return page(response, request, 200, cardPage({ card, style }));
      if (request.method === "POST") return this.press(service, card, request, response, style);
      return send(response, request, 405, "text/plain", "");
    }
    if (kind === "p" && name !== undefined && read) {
      if (!parseCardPictureFileName(name) || !pictureNamesOf(card.body).includes(name))
        return notFound(response, request);
      const picture = await this.options.tools
        .call(service, "card_media", { kind: "picture", id: name, card: card.id })
        .catch(() => undefined);
      const bytes = pictureBytes(picture);
      if (!bytes) return notFound(response, request);
      return send(response, request, 200, bytes.contentType, bytes.data);
    }
    return notFound(response, request);
  }

  private async press(
    service: string,
    card: Card,
    request: IncomingMessage,
    response: ServerResponse,
    style: string,
  ): Promise<void> {
    const form = await readForm(request);
    if (!form) return send(response, request, 400, "text/plain", "");
    const button = form.get(FIELD.button);
    const version = form.get(FIELD.version);
    const refused = (status: number, notice: Notice, current: Card) =>
      page(response, request, status, cardPage({ card: current, style, notice }));
    if (!button || !version) return refused(422, "failed", card);
    const answers: GivenAnswer[] = [];
    for (const question of askedOf(card.body)) {
      const written = form.get(`${FIELD.written}${question.name}`)?.trim();
      // A picked radio cannot be unpicked, so on a one-value question the written words replace the pick, as the window's row does.
      const values =
        written && !question.multiple
          ? []
          : form.getAll(`${FIELD.answer}${question.name}`).filter((one) => one !== "");
      // An untouched question is left out, so it sends what the window sends untouched.
      if (values.length === 0 && !written) continue;
      answers.push({ name: question.name, values, ...(written ? { written } : {}) });
    }
    const words = form.get(FIELD.words)?.trim();
    try {
      const done = (await this.options.tools.call(service, "choose", {
        card: card.id,
        version,
        button,
        ...(answers.length ? { answers } : {}),
        ...(words ? { words } : {}),
      })) as { pressed?: string };
      return page(response, request, 200, sentPage(done.pressed ?? "", style));
    } catch (error) {
      if (
        error instanceof ConnectorGrantRefused ||
        error instanceof ConnectorWindowOnly ||
        error instanceof ConnectorOutOfScope
      )
        return refused(403, "owner-only", card);
      // A redrawn card is drawn again as it is now, which the refusal carries.
      if (error instanceof ToolConflict) {
        const now = (await this.options.tools.answerCards(service))?.find(
          (one) => one.id === card.id,
        );
        return now ? refused(409, "changed", now) : notFound(response, request);
      }
      return refused(422, "failed", card);
    }
  }
}

function pictureBytes(read: unknown): { contentType: string; data: Buffer } | undefined {
  if (!read || typeof read !== "object") return undefined;
  const { contentType, data } = read as { contentType?: unknown; data?: unknown };
  if (typeof contentType !== "string" || typeof data !== "string") return undefined;
  return { contentType, data: Buffer.from(data, "base64") };
}

/** The urlencoded form a press sends, or undefined when it is another kind of body or too large. */
async function readForm(request: IncomingMessage): Promise<URLSearchParams | undefined> {
  if (!/^application\/x-www-form-urlencoded\b/i.test(request.headers["content-type"] ?? ""))
    return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > FORM_MAX_BYTES) return undefined;
    chunks.push(chunk as Buffer);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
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
  csp = ANSWER_PAGE_CSP,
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

function page(
  response: ServerResponse,
  request: IncomingMessage,
  status: number,
  html: string,
): void {
  send(response, request, status, "text/html; charset=utf-8", html);
}

function notFound(response: ServerResponse, request: IncomingMessage): void {
  send(response, request, 404, "text/html; charset=utf-8", notFoundPage());
}
