import { CONNECTION_MAX_FRAME_BYTES } from "@shared/connection";
import { PROTOCOL_VERSION } from "@shared/ipc";
import { WebSocket } from "ws";
import { DeviceOutOfReachError } from "../connection/connection";
import { CONTRACT_CHANGES } from "../connection/contractChanges";
import { ConversationNotOpenError } from "../connection/conversationNotOpen";
import { dialLocalDoor } from "../connection/localDoor";
import { OrderTooLongError } from "../connection/orderFrame";
import type { NamedToHost } from "./fork_hostCrossing";
import { hostPlaces } from "./fork_hostFolder";
import { messageOf, readToApp, type ToApp, type ToHost } from "./fork_hostWire";

/**
 * The app's end of the local link to one crew host
 * (docs/helper/fork_crew-host.md): it dials the host's door until it answers,
 * says which start of the app is speaking, and dials again whenever the link
 * drops, until it is closed or the host says it has heard a newer start.
 */

const RETRY_MS = [50, 100, 250, 500, 1_000];
const DIAL_TIMEOUT_MS = 5_000;

type Waiting = { resolve: (value: unknown) => void; reject: (error: Error) => void };

/** The app cannot answer a host's ask yet and did nothing of it: the host asks again. */
export class AskLater extends Error {}

export type HostClientOptions = {
  id: string;
  dir: string;
  /** This start's number (`takeRunNumber`). */
  run: number;
  /** The link is up, before anything the host asks is answered; asks wait until it settles. */
  welcomed(): Promise<void>;
  /** Answers one work request; `AskLater` has the host ask it again. */
  answer(channel: string, args: unknown): Promise<unknown>;
  away(): void;
  /** The host answers a newer start of the app: this one is over and orders nothing more. */
  refused(heard: number): void;
  log(line: string): void;
};

export class HostClient {
  private socket: WebSocket | undefined;
  private open = false;
  /** How many links this host has answered on, so what one link read is not taken for the next one's. */
  private linked = 0;
  private ready: Promise<void> = Promise.resolve();
  private readonly waiting = new Map<number, Waiting>();
  private lastId = 0;
  private tries = 0;
  private timer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(private readonly options: HostClientOptions) {
    void this.dial();
  }

  get id(): string {
    return this.options.id;
  }

  get inReach(): boolean {
    return this.open;
  }

  get link(): number {
    return this.linked;
  }

  order(channel: string, args: unknown, named?: NamedToHost): Promise<unknown> {
    return this.ask((id) => ({ t: "order", id, channel, args, ...(named ? { named } : {}) }));
  }

  async rests(task: string): Promise<boolean> {
    return (await this.ask((id) => ({ t: "rests", id, task }))) === true;
  }

  async letGo(task: string, through: number): Promise<boolean> {
    return (await this.ask((id) => ({ t: "let-go", id, task, through }))) === true;
  }

  async stopSafely(task: string): Promise<void> {
    await this.ask((id) => ({ t: "stop-safely", id, task }));
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.socket?.close();
    this.dropped();
  }

  private ask(frame: (id: number) => ToHost): Promise<unknown> {
    if (!this.open)
      return Promise.reject(
        // i18n-exempt: a log line's words, never shown to a person
        new DeviceOutOfReachError("The crew host is not in reach, so nothing was sent."),
      );
    const id = ++this.lastId;
    const text = JSON.stringify(frame(id));
    // A longer one would end the link, and every ask waiting on it.
    const bytes = Buffer.byteLength(text, "utf8");
    if (bytes > CONNECTION_MAX_FRAME_BYTES) return Promise.reject(new OrderTooLongError(bytes));
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.sendText(text);
    });
  }

  private async dial(): Promise<void> {
    try {
      const socket = await dialLocalDoor(hostPlaces(this.options.dir).door, DIAL_TIMEOUT_MS);
      if (this.closed) return socket.terminate();
      this.socket = socket;
      socket.on("error", () => {});
      socket.on("open", () => this.hello());
      socket.on("close", () => {
        if (this.socket !== socket) return;
        this.dropped();
        this.again();
      });
      socket.on("message", (data) => {
        try {
          this.hear(readToApp(data));
        } catch (error) {
          // i18n-exempt: a line of the log, which developers read
          this.options.log(`${this.id} said what the app does not read: ${messageOf(error)}`);
          socket.terminate();
        }
      });
    } catch {
      // Its door is not open yet, or its process is gone: whoever manages the host tells which.
      this.again();
    }
  }

  private again(): void {
    if (this.closed) return;
    const wait = RETRY_MS[Math.min(this.tries, RETRY_MS.length - 1)];
    this.tries += 1;
    this.timer = setTimeout(() => void this.dial(), wait);
  }

  private hello(): void {
    this.send({
      t: "hello",
      run: this.options.run,
      contract: PROTOCOL_VERSION,
      changes: [...CONTRACT_CHANGES.names],
    });
  }

  private hear(frame: ToApp): void {
    switch (frame.t) {
      case "welcome":
        this.open = true;
        this.linked += 1;
        this.tries = 0;
        this.ready = this.options.welcomed().catch((error: unknown) => {
          // i18n-exempt: a line of the log, which developers read
          this.options.log(`could not take up ${this.id}'s work: ${messageOf(error)}`);
        });
        return;
      case "refused":
        this.close();
        this.options.refused(frame.heard);
        return;
      case "answer": {
        const waiting = this.waiting.get(frame.id);
        this.waiting.delete(frame.id);
        if (frame.notOpen) waiting?.reject(new ConversationNotOpenError());
        else if (frame.error !== undefined) waiting?.reject(new Error(frame.error));
        else waiting?.resolve(frame.value);
        return;
      }
      case "ask":
        void this.answer(frame);
    }
  }

  private async answer(asked: Extract<ToApp, { t: "ask" }>): Promise<void> {
    const { id, channel, args } = asked;
    const { socket } = this;
    await this.ready;
    const frame: ToHost = await this.options.answer(channel, args).then(
      (value) => ({ t: "answer", id, value }),
      (error: unknown) =>
        error instanceof AskLater
          ? { t: "answer", id, later: true }
          : { t: "answer", id, error: messageOf(error) },
    );
    // A later link asks it again under the same call id and hears the kept answer.
    if (this.socket === socket) this.send(frame);
  }

  private dropped(): void {
    const was = this.open;
    this.open = false;
    this.socket = undefined;
    for (const waiting of this.waiting.values())
      waiting.reject(new DeviceOutOfReachError("The crew host went out of reach."));
    this.waiting.clear();
    if (was) this.options.away();
  }

  private send(frame: ToHost): void {
    this.sendText(JSON.stringify(frame));
  }

  private sendText(text: string): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(text);
  }
}
