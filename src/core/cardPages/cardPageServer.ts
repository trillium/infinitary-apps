import { randomUUID } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { type NetworkInterfaceInfo, networkInterfaces } from "node:os";
import { CARD_FILE_PIECE_BYTES, type CardFilePiece } from "@shared/cardFiles";
import {
  CARD_PAGE_KEY_FRAGMENT,
  CARD_PAGE_KEY_HEADER,
  CARD_PAGE_PATH,
  CARD_PAGE_PORT,
} from "@shared/cardPages";
import type { Card, CardMessage, PastCard, ShellEffect } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import { asFromThePage } from "../askedFromTheCommand";
import { LOOPBACK_ADDRESS } from "../connection/addresses";
import {
  hostAndPort,
  hostIsOurs,
  originIsOurs,
  peerIsLoopback,
  peerIsOurs,
  tailnetInterfaceAddresses,
} from "../connection/webDoor";
import { FIELD, mapPictures, pictureNamesOf } from "../connector/answerPage";
import { askedOf, type GivenAnswer, windowAnswers } from "../connector/windowAnswers";
import type { Screens } from "../devices/screens";
import type { ApprovingDevice } from "../secrets/approvalCard";
import {
  approvedElsewhere,
  CARD_PAGE_CSP,
  closedSection,
  headingMarkup,
  openSection,
  type SectionNotice,
  shellDocument,
  waitingSection,
} from "./cardPageDocument";
import type { CardPage } from "./cardPageStore";
import type { CardPages } from "./cardPages";

/** The core's requests, asked as the captain. */
export type CardPageDispatch = (channel: string, args: unknown[]) => Promise<unknown>;

export type CardPageServerOptions = {
  pages: Pick<CardPages, "held" | "title">;
  screens: Pick<Screens, "list" | "front" | "deviceOf">;
  /** The devices enrolled to approve a secret. */
  approvingDevices: () => readonly ApprovingDevice[];
  /** A link into the web view while it is on. */
  webViewLink: () => string | undefined;
  /** The app's own look, which the page is drawn in. */
  style: () => string;
  port?: number;
  /** This computer's network interfaces; a test names its own. */
  interfaces?: () => NodeJS.Dict<NetworkInterfaceInfo[]>;
  log?: (line: string) => void;
};

const FORM_BYTES = 64 * 1024;
/** How long a request in flight has to finish once the listener stops. */
const STOP_GRACE_MS = 30_000;
const PAGE_ID = /^pg-[0-9a-f]{12}$/;

type Route = {
  page: CardPage;
  cardId: string | undefined;
  rest: string[];
};

/**
 * Serves each live card page (docs/card-pages.md) on loopback and this
 * computer's tailnet addresses, and only while a page is up. It shares no
 * listener with a client's answer page. Whoever holds a page's key decides its
 * cards as the captain: every press goes through `inf:cards:act`, so each of
 * the window's checks still runs.
 */
export class CardPageServer {
  private dispatcher: CardPageDispatch | undefined;
  private servers: Server[] = [];
  private listening: string[] = [];
  private port = 0;
  private wanted = false;
  private asked = "";
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly options: CardPageServerOptions) {}

  bind(dispatch: CardPageDispatch): void {
    this.dispatcher = dispatch;
  }

  /** Whether another device can reach it: loopback alone is this computer's own. */
  reachesOtherDevices(): boolean {
    return this.listening.some((one) => !peerIsLoopback(one));
  }

  /** Where it listens now, as `host:port`. */
  addresses(): string[] {
    return this.listening.map((address) => hostAndPort(address, this.port));
  }

  /**
   * The address that carries a page's key: the first tailnet address, so the
   * phone and another computer reach it, else loopback. The key rides the
   * fragment, which a browser never sends.
   */
  address(pageId: string, key: string): string | undefined {
    const address = this.listening.find((one) => !peerIsLoopback(one)) ?? this.listening[0];
    if (!address) return undefined;
    return `http://${hostAndPort(address, this.port)}${CARD_PAGE_PATH}${pageId}#${CARD_PAGE_KEY_FRAGMENT}=${key}`;
  }

  /** Listens while `live` pages are up, on the addresses this computer has now. */
  sync(live: number): void {
    this.wanted = live > 0;
    this.queue = this.queue.then(() => this.reconcile()).catch((caught) => this.warn(caught));
  }

  /** Resolves once every change asked so far is done. */
  settled(): Promise<void> {
    return this.queue;
  }

  async close(): Promise<void> {
    this.sync(0);
    await this.settled();
  }

  private warn(caught: unknown): void {
    // i18n-exempt: a log line
    (this.options.log ?? console.warn)(`[infinitary] card pages: ${String(caught)}`);
  }

  private addressesWanted(): string[] {
    const interfaces = (this.options.interfaces ?? networkInterfaces)();
    return this.wanted ? [LOOPBACK_ADDRESS, ...tailnetInterfaceAddresses(interfaces)] : [];
  }

  private async reconcile(): Promise<void> {
    const wanted = this.addressesWanted();
    // Compared with what was asked, not what bound: a rebind drops requests in flight.
    if (wanted.join() === this.asked) return;
    // The port is kept across a rebind, so an address already given still answers.
    const kept = this.port;
    this.stop();
    this.asked = wanted.join();
    if (wanted.length === 0) return;
    try {
      if (!(await this.listenOn(wanted, kept || (this.options.port ?? CARD_PAGE_PORT), "move")))
        await this.listenOn(wanted, 0, "skip");
    } catch (caught) {
      this.asked = "";
      throw caught;
    }
  }

  /**
   * Listens on every address at one port, so one address names them all.
   * Another program holding the port at any of them answers false, to move
   * all of them; on the second try a tailnet address that will not bind is
   * left out, and the others still listen.
   */
  private async listenOn(
    addresses: readonly string[],
    first: number,
    taken: "move" | "skip",
  ): Promise<boolean> {
    let port = first;
    for (const address of addresses) {
      try {
        const server = await this.listen(address, port);
        port = (server.address() as AddressInfo).port;
        this.port = port;
        this.servers.push(server);
        this.listening.push(address);
      } catch (caught) {
        if (taken === "move" && (caught as NodeJS.ErrnoException).code === "EADDRINUSE") {
          this.stop();
          return false;
        }
        if (address === LOOPBACK_ADDRESS) throw caught;
        this.warn(caught);
      }
    }
    return true;
  }

  private listen(host: string, port: number): Promise<Server> {
    const server = createServer((request, response) => {
      void this.serve(request, response).catch((caught) => {
        this.warn(caught);
        if (!response.headersSent) this.send(response, 500, "text/plain", "");
        else response.destroy();
      });
    });
    server.requestTimeout = 30_000;
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen({ host, port }, () => {
        server.off("error", reject);
        resolve(server);
      });
    });
  }

  private stop(): void {
    const servers = this.servers;
    this.servers = [];
    this.listening = [];
    this.port = 0;
    this.asked = "";
    for (const server of servers) {
      // Not closeAllConnections: the press that decided the last card is still
      // being answered. close() frees the port at once, so nothing waits here.
      server.close();
      server.closeIdleConnections();
      setTimeout(() => server.closeAllConnections(), STOP_GRACE_MS).unref();
    }
  }

  private send(
    response: ServerResponse,
    status: number,
    type: string,
    body: string | Buffer,
    headers: OutgoingHttpHeaders = {},
  ): void {
    response.writeHead(status, {
      "content-type": `${type}; charset=utf-8`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "content-security-policy": CARD_PAGE_CSP,
      ...headers,
    });
    response.end(body);
  }

  /** The one answer to a wrong key, an ended page and a card outside the page. */
  private notFound(response: ServerResponse): void {
    // i18n-exempt: an HTTP body no person reads: the page draws its own words
    this.send(response, 404, "text/plain", "Not found\n");
  }

  private async serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (
      !peerIsOurs(request.socket.remoteAddress) ||
      !hostIsOurs(request.headers.host) ||
      !originIsOurs(request)
    )
      return this.send(response, 403, "text/plain", "");
    const path = new URL(request.url ?? "/", "http://card-pages.invalid").pathname;
    if (request.method === "GET" && path.startsWith(CARD_PAGE_PATH)) {
      if (!PAGE_ID.test(path.slice(CARD_PAGE_PATH.length))) return this.notFound(response);
      return this.send(response, 200, "text/html", shellDocument(this.options.style()));
    }
    const route = this.route(request, path);
    if (!route || !this.dispatcher) return this.notFound(response);
    const { page, cardId, rest } = route;
    const get = request.method === "GET";
    const post = request.method === "POST";
    if (cardId === undefined) {
      if (get && rest.length === 0) return this.whole(response, page);
      if (get && rest[0] === "state") return this.state(response, page);
      return this.notFound(response);
    }
    const [action, name] = rest;
    if (get && action === undefined) return this.html(response, await this.section(cardId));
    if (get && action === "files" && name) return this.file(response, cardId, name);
    if (post && action === "press")
      return this.orRefused(response, cardId, () => this.press(request, response, cardId));
    if (post && action === "reply")
      return this.orRefused(response, cardId, () => this.reply(request, response, cardId));
    if (post && action === "phone") return this.phone(response, cardId);
    if (post && action === "note-done")
      return this.orRefused(response, cardId, () => this.noteDone(request, response, cardId));
    return this.notFound(response);
  }

  /** `/api/<page>[/c/<card>][/…]`, for a live page whose key the request carries. */
  private route(request: IncomingMessage, path: string): Route | undefined {
    let parts: string[];
    try {
      parts = path.split("/").slice(1).map(decodeURIComponent);
    } catch {
      return undefined;
    }
    const [api, pageId, ...rest] = parts;
    const key = request.headers[CARD_PAGE_KEY_HEADER];
    if (api !== "api" || !pageId || typeof key !== "string") return undefined;
    const page = this.options.pages.held(pageId, key);
    if (!page) return undefined;
    if (rest[0] !== "c") return { page, cardId: undefined, rest };
    const cardId = rest[1];
    if (!cardId || !page.cardIds.includes(cardId)) return undefined;
    return { page, cardId, rest: rest.slice(2) };
  }

  private html(response: ServerResponse, body: string, status = 200): void {
    this.send(response, status, "text/html", body);
  }

  private ask(channel: string, args: unknown[]): Promise<unknown> {
    if (!this.dispatcher) throw new Error("The card pages are not bound to the core yet.");
    return this.dispatcher(channel, args);
  }

  private async stack(): Promise<Card[]> {
    return (await this.ask("inf:cards:list", [])) as Card[];
  }

  /**
   * Asks as a press on the page. This computer reaches the page on loopback or
   * on an address listened on, so any other peer is another device.
   */
  private asThePage(request: IncomingMessage, channel: string, args: unknown[]): Promise<unknown> {
    const peer = request.socket.remoteAddress ?? "";
    const here = peerIsLoopback(peer) || this.listening.includes(peer);
    return asFromThePage(() => this.ask(channel, args), here);
  }

  private async openCard(cardId: string, cards?: readonly Card[]): Promise<Card | undefined> {
    return (cards ?? (await this.stack())).find((card) => card.id === cardId);
  }

  private async past(cardId: string): Promise<PastCard | undefined> {
    return ((await this.ask("inf:cards:past", [cardId])) as PastCard | null) ?? undefined;
  }

  private async messages(cardId: string): Promise<CardMessage[]> {
    const thread = (await this.ask("inf:cards:thread", [cardId])) as { messages: CardMessage[] };
    return thread.messages;
  }

  private stampOf(card: Card, messages: readonly CardMessage[]): string {
    return `${versionOfCard(card)}#${messages.length}${card.ended ? "#ended" : ""}`;
  }

  /** The body with its pictures inline, since a request for one could not carry the key. */
  private async inlined(body: string): Promise<string> {
    const data = new Map<string, string>();
    for (const name of new Set(pictureNamesOf(body))) {
      try {
        const picture = (await this.ask("inf:cards:picture", [name])) as {
          contentType: string;
          data: string;
        };
        data.set(name, `data:${picture.contentType};base64,${picture.data}`);
      } catch {
        // A picture no longer kept draws as its alternative words.
      }
    }
    return mapPictures(body, (name) => data.get(name) ?? "");
  }

  private async section(
    cardId: string,
    notice?: SectionNotice,
    cards?: readonly Card[],
  ): Promise<string> {
    const past = await this.past(cardId);
    const style = this.options.style();
    if (past)
      return closedSection({
        past,
        body: await this.inlined(past.body),
        style,
        ...(notice ? { notice } : {}),
      });
    const card = await this.openCard(cardId, cards);
    if (!card) return waitingSection(cardId, this.options.pages.title(cardId) ?? cardId);
    const messages = await this.messages(cardId);
    // Drawing it here is the captain seeing this version, as the window records it.
    if (card.offerId) await this.ask("inf:cards:seen", [cardId, card.offerId]);
    return openSection({
      card,
      body: await this.inlined(card.body),
      style,
      stamp: this.stampOf(card, messages),
      version: versionOfCard(card),
      messages,
      ...(notice ? { notice } : {}),
    });
  }

  private async whole(response: ServerResponse, page: CardPage): Promise<void> {
    const sections: string[] = [];
    const cards = await this.stack();
    for (const id of page.cardIds) sections.push(await this.section(id, undefined, cards));
    this.html(response, headingMarkup(page.title, page.why) + sections.join(""));
  }

  private async state(response: ServerResponse, page: CardPage): Promise<void> {
    const stamps: Record<string, string> = {};
    const cards = await this.stack();
    for (const id of page.cardIds) {
      if (await this.past(id)) stamps[id] = "closed";
      else {
        const card = await this.openCard(id, cards);
        stamps[id] = card ? this.stampOf(card, await this.messages(id)) : "waiting";
      }
    }
    this.send(response, 200, "application/json", JSON.stringify(stamps));
  }

  private stale(response: ServerResponse): void {
    this.send(response, 409, "text/plain", "");
  }

  /** A request the app refuses by throwing is drawn with its reason, as the window shows it. */
  private async orRefused(
    response: ServerResponse,
    cardId: string,
    run: () => Promise<void>,
  ): Promise<void> {
    try {
      await run();
    } catch (caught) {
      this.warn(caught);
      const reason = caught instanceof Error ? caught.message : String(caught);
      this.html(response, await this.section(cardId, { kind: "refused", reason }));
    }
  }

  private async press(
    request: IncomingMessage,
    response: ServerResponse,
    cardId: string,
  ): Promise<void> {
    const form = await readForm(request);
    if (!form) return this.send(response, 400, "text/plain", "");
    const card = await this.openCard(cardId);
    if (!card || form.get(FIELD.version) !== versionOfCard(card)) return this.stale(response);
    const button = card.actions?.find((one) => one.id === form.get(FIELD.button));
    if (!button || approvedElsewhere(button)) return this.stale(response);
    const given: GivenAnswer[] = [];
    for (const question of askedOf(card.body)) {
      const written = form.get(`${FIELD.written}${question.name}`)?.trim();
      // A picked radio cannot be unpicked, so written words replace a one-value pick, as the window's row does.
      const values =
        written && !question.multiple
          ? []
          : form.getAll(`${FIELD.answer}${question.name}`).filter((one) => one !== "");
      if (values.length === 0 && !written) continue;
      given.push({ name: question.name, values, ...(written ? { written } : {}) });
    }
    const read = windowAnswers(card, given, form.get(FIELD.words)?.trim() || undefined);
    if ("refusal" in read)
      return this.html(
        response,
        await this.section(cardId, { kind: "refused", reason: read.refusal }),
      );
    // The window's footer holds its default button until every required question has an answer.
    if (button.default && read.missing.length > 0)
      return this.html(
        response,
        await this.section(cardId, { kind: "missing", questions: read.missing.join(", ") }),
      );
    const result = (await this.asThePage(request, "inf:cards:act", [
      card.id,
      button.id,
      "chrome",
      read.answers.length > 0 ? { answers: read.answers } : null,
      submissionOf(card),
    ])) as { refusal?: string; effect?: ShellEffect };
    if (result.refusal)
      return this.html(
        response,
        await this.section(cardId, { kind: "refused", reason: result.refusal }),
      );
    const opens = result.effect ? this.opens(result.effect) : undefined;
    this.html(
      response,
      await this.section(cardId, {
        kind: "done",
        choice: button.label,
        ...(opens ? { opens } : {}),
      }),
    );
  }

  /** What an open button names, and the web view's link while it is on. */
  private opens(effect: ShellEffect): { screen: string; webView?: string } | undefined {
    if (effect.kind !== "open") return undefined;
    const names: Partial<Record<typeof effect.target, () => string>> = {
      settings: () => m.shellTopBarSettings(),
      subscriptions: () => m.cardPageScreenSubscriptions(),
      projects: () => m.panelSettingsProjects(),
      devices: () => m.panelSettingsDevices(),
      browser: () => m.cardPageScreenBrowser(),
      wrapped: () => m.settingsUsageWrappedHeading(),
    };
    const screen = names[effect.target]?.();
    if (!screen) return undefined;
    const webView = this.options.webViewLink();
    return { screen, ...(webView ? { webView } : {}) };
  }

  private async reply(
    request: IncomingMessage,
    response: ServerResponse,
    cardId: string,
  ): Promise<void> {
    const words = (await readForm(request))?.get(FIELD.words)?.trim();
    if (!words) return this.send(response, 400, "text/plain", "");
    await this.asThePage(request, "inf:cards:reply", [
      cardId,
      { text: words },
      { id: `page-${randomUUID()}` },
    ]);
    this.html(response, await this.section(cardId));
  }

  /** Puts the card in front on an approving phone, where its approval is a device's own. */
  private async phone(response: ServerResponse, cardId: string): Promise<void> {
    const approving = this.options.approvingDevices();
    const phone = this.options.screens.list().find(
      (screen) =>
        screen.kind === "phone" &&
        // A key with no paired device keeps only the name it was enrolled with.
        approving.some(({ paired, label }) =>
          paired ? paired === this.options.screens.deviceOf(screen.screen) : label === screen.on,
        ),
    );
    if (!phone) return this.html(response, await this.section(cardId, { kind: "phone-none" }));
    this.options.screens.front(phone.screen, cardId);
    this.html(response, await this.section(cardId, { kind: "phone-sent", phone: phone.on }));
  }

  private async noteDone(
    request: IncomingMessage,
    response: ServerResponse,
    cardId: string,
  ): Promise<void> {
    const form = await readForm(request);
    const card = await this.openCard(cardId);
    if (!card?.noteDone || form?.get("version") !== versionOfCard(card))
      return this.stale(response);
    await this.asThePage(request, "inf:cards:note-done", [cardId, submissionOf(card)]);
    this.html(response, await this.section(cardId));
  }

  /** A file of an open or closed card, read in the pieces a window saves it in. */
  private async file(response: ServerResponse, cardId: string, fileId: string): Promise<void> {
    const files = (await this.openCard(cardId))?.files ?? (await this.past(cardId))?.files;
    if (!files?.some((file) => file.id === fileId)) return this.notFound(response);
    let offset = 0;
    for (;;) {
      const piece = (await this.ask("inf:cards:file", [cardId, fileId, offset])) as CardFilePiece;
      if (offset === 0)
        response.writeHead(200, {
          "content-type": "application/octet-stream",
          "content-length": piece.bytes,
          // i18n-exempt: an HTTP header value
          "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(piece.name)}`,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        });
      const bytes = Buffer.from(piece.data, "base64");
      response.write(bytes);
      offset += bytes.length;
      if (bytes.length < CARD_FILE_PIECE_BYTES || offset >= piece.bytes) break;
    }
    response.end();
  }
}

const versionOfCard = (card: Card): string => `${card.offerId ?? ""}/${card.lifecycleId ?? ""}`;

const submissionOf = (card: Card) => ({
  id: `page-${randomUUID()}`,
  ...(card.offerId ? { offerId: card.offerId } : {}),
  ...(card.lifecycleId ? { lifecycleId: card.lifecycleId } : {}),
});

/** A posted form, or nothing when it is not one or is too large. */
async function readForm(request: IncomingMessage): Promise<URLSearchParams | undefined> {
  if (!/^application\/x-www-form-urlencoded\b/i.test(request.headers["content-type"] ?? ""))
    return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > FORM_BYTES) return undefined;
    chunks.push(chunk as Buffer);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}
