import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { CONNECTION_MAX_FRAME_BYTES, CONNECTION_PATH } from "@shared/connection";
import { PROTOCOL_VERSION, type WorkInvokeChannel } from "@shared/ipc";
import { WebSocket, WebSocketServer } from "ws";
import { CONTRACT_CHANGES } from "../connection/contractChanges";
import { ConversationNotOpenError } from "../connection/conversationNotOpen";
import { type OpenLocalDoor, openLocalDoor } from "../connection/localDoor";
import {
  HomeLinkStoppedError,
  HomeRefusalError,
  WorkRequestAbortedError,
} from "../devices/homeLink";
import { createKeyIdentity } from "../devices/identity";
import type { OwnAsk } from "./fork_hostAsks";
import type { NamedToHost } from "./fork_hostCrossing";
import type { HostFolder } from "./fork_hostFolder";
import { messageOf, readToHost, type ToApp, type ToHost } from "./fork_hostWire";

/**
 * A crew host's end of the local link (docs/helper/fork_crew-host.md): a
 * loopback door of its own (`openLocalDoor`), whose address, pin and key only
 * this account can read in the host's folder, so no pairing stands between the
 * app and its own host. The host listens and the app dials, since the host is
 * the one that stays.
 *
 * It answers one app at a time, the newest start it has heard. Each ask waits
 * while no app is there and goes again under the same call id to the next one,
 * as a computer that runs work asks its home (`HomeLink.ask`).
 */

// i18n-exempt: the name in a certificate only the app checks
const DOOR_NAME = "Infinitary crew host";
/** How long a socket may stay without its hello. */
const HELLO_WAIT_MS = 10_000;
/** When an ask the app could not answer yet goes again. */
const LATER_MS = 1_000;

type Asked = {
  id: number;
  channel: WorkInvokeChannel | OwnAsk;
  args: unknown;
  everSent: boolean;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

type Hello = Extract<ToHost, { t: "hello" }>;

export type HostLinkOptions = {
  folder: HostFolder;
  /** Does one order; what it throws is said back in its own words. */
  order(channel: string, args: unknown, named: NamedToHost | undefined): Promise<unknown>;
  /** Whether nothing of the task runs here. */
  rests(task: string): Promise<boolean>;
  letGo(task: string, through: number): Promise<boolean>;
  stopSafely(task: string): Promise<void>;
  /** An app was welcomed: what it has not kept goes to it now. */
  reached(): void;
  /** No app is there until the next one is welcomed. */
  away?(): void;
  log(line: string): void;
};

export class HostLink {
  private app: { socket: WebSocket } | undefined;
  private heard: Hello | undefined;
  private readonly asked = new Map<number, Asked>();
  private readonly later = new Set<NodeJS.Timeout>();
  private lastId = 0;
  private stopped = false;

  private constructor(
    private readonly options: HostLinkOptions,
    private readonly server: Server,
    private readonly door: OpenLocalDoor,
  ) {}

  static async open(options: HostLinkOptions): Promise<HostLink> {
    const identity = createKeyIdentity(DOOR_NAME);
    const server = createServer({
      key: identity.key,
      cert: identity.cert,
      minVersion: "TLSv1.3",
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const { folder } = options;
    // Listening first: a folder that holds a key always names a door that answers.
    const door = openLocalDoor(
      folder.places.door,
      `127.0.0.1:${(server.address() as AddressInfo).port}`,
      identity.cert,
      { pid: process.pid, startedAt: folder.startedAt },
    );
    const link = new HostLink(options, server, door);
    const sockets = new WebSocketServer({
      noServer: true,
      clientTracking: false,
      perMessageDeflate: false,
      maxPayload: CONNECTION_MAX_FRAME_BYTES,
    });
    server.on("request", (_request, response) => response.writeHead(404).end());
    server.on("upgrade", (request, socket, head) => {
      if (request.url !== CONNECTION_PATH || !door.admits(request)) {
        socket.destroy();
        return;
      }
      sockets.handleUpgrade(request, socket, head, (opened) => link.take(opened));
    });
    return link;
  }

  linked(): boolean {
    return this.app !== undefined;
  }

  /** The newest app's, also while it is away: the next to come is that build or a later one. */
  homeVersion(): string | null {
    return this.heard?.contract ?? null;
  }

  homeChanges(): readonly string[] | null {
    return this.heard?.changes ?? null;
  }

  /** Asks no app has answered yet. */
  waiting(): number {
    return this.asked.size;
  }

  ask(channel: WorkInvokeChannel | OwnAsk, args: unknown, signal?: AbortSignal): Promise<unknown> {
    if (this.stopped) return Promise.reject(new HomeLinkStoppedError(false));
    if (signal?.aborted) return Promise.reject(new WorkRequestAbortedError(false, signal.reason));
    return new Promise((resolve, reject) => {
      const id = ++this.lastId;
      const done = () => {
        this.asked.delete(id);
        signal?.removeEventListener("abort", withdrawn);
      };
      const asked: Asked = {
        id,
        channel,
        args,
        everSent: false,
        resolve: (value) => {
          done();
          resolve(value);
        },
        reject: (error) => {
          done();
          reject(error);
        },
      };
      const withdrawn = () =>
        asked.reject(new WorkRequestAbortedError(asked.everSent, signal?.reason));
      signal?.addEventListener("abort", withdrawn, { once: true });
      this.asked.set(id, asked);
      this.sendAsked(asked);
    });
  }

  async close(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.door.close();
    for (const timer of this.later) clearTimeout(timer);
    this.app?.socket.close();
    for (const asked of [...this.asked.values()])
      asked.reject(new HomeLinkStoppedError(asked.everSent));
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private take(socket: WebSocket): void {
    const unsaid = setTimeout(() => socket.terminate(), HELLO_WAIT_MS);
    // i18n-exempt: a line of the log, which developers read
    socket.on("error", (error) => this.options.log(`the app's link failed: ${messageOf(error)}`));
    socket.on("close", () => {
      clearTimeout(unsaid);
      if (this.app?.socket !== socket) return;
      this.app = undefined;
      this.options.away?.();
    });
    socket.on("message", (data) => {
      // Not answered: the link's end tells the app that the order reached nobody.
      if (this.stopped) return;
      let frame: ToHost;
      try {
        frame = readToHost(data);
      } catch (error) {
        // i18n-exempt: a line of the log, which developers read
        this.options.log(`the app said what this host does not read: ${messageOf(error)}`);
        socket.terminate();
        return;
      }
      if (frame.t === "hello") {
        clearTimeout(unsaid);
        this.hello(socket, frame);
      } else if (this.app?.socket === socket) this.hear(socket, frame);
    });
  }

  private hello(socket: WebSocket, hello: Hello): void {
    const { folder } = this.options;
    if (!folder.hears(hello.run)) {
      this.send(socket, { t: "refused", heard: folder.run });
      socket.close();
      return;
    }
    const earlier = this.app?.socket;
    this.app = { socket };
    this.heard = hello;
    earlier?.terminate();
    this.send(socket, {
      t: "welcome",
      host: folder.id,
      pid: process.pid,
      contract: PROTOCOL_VERSION,
      changes: [...CONTRACT_CHANGES.names],
    });
    for (const asked of this.asked.values()) this.sendAsked(asked);
    this.options.reached();
  }

  private hear(socket: WebSocket, frame: Exclude<ToHost, Hello>): void {
    switch (frame.t) {
      case "order":
        this.reply(socket, frame.id, this.options.order(frame.channel, frame.args, frame.named));
        return;
      case "let-go":
        this.reply(socket, frame.id, this.options.letGo(frame.task, frame.through));
        return;
      case "rests":
        this.reply(socket, frame.id, this.options.rests(frame.task));
        return;
      case "stop-safely":
        this.reply(socket, frame.id, this.options.stopSafely(frame.task));
        return;
      case "answer": {
        const asked = this.asked.get(frame.id);
        if (!asked) return;
        if (frame.later) this.askLater(asked);
        else if (frame.error !== undefined) asked.reject(new HomeRefusalError(frame.error));
        else asked.resolve(frame.value);
      }
    }
  }

  private reply(socket: WebSocket, id: number, doing: Promise<unknown>): void {
    void doing.then(
      (value) => this.send(socket, { t: "answer", id, value }),
      (error: unknown) =>
        this.send(socket, {
          t: "answer",
          id,
          error: messageOf(error),
          ...(error instanceof ConversationNotOpenError ? { notOpen: true } : {}),
        }),
    );
  }

  private askLater(asked: Asked): void {
    const timer = setTimeout(() => {
      this.later.delete(timer);
      if (this.asked.has(asked.id)) this.sendAsked(asked);
    }, LATER_MS);
    this.later.add(timer);
  }

  private sendAsked(asked: Asked): void {
    if (!this.app) return;
    asked.everSent = true;
    this.send(this.app.socket, {
      t: "ask",
      id: asked.id,
      channel: asked.channel,
      args: asked.args,
    });
  }

  private send(socket: WebSocket, frame: ToApp): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame));
  }
}
