import type { AddressInfo } from "node:net";
import { type WebSocket, WebSocketServer } from "ws";

/**
 * A stand-in for the person's own voice service (docs/fork_voice-service.md,
 * "The connection"), for journeys: it takes each call's socket, answers
 * `start` with `ready`, and hears, asks, speaks and hangs up when a journey
 * says so. It reads nothing out of the sound it is sent and plays no model,
 * so it proves the app's side of the connection, never a real service's rules.
 *
 * @journey-area src/core/call/fork_voiceService.ts
 * @journey-area src/core/call/fork_liveVoiceModels.ts
 * @journey-area src/shared/fork_voiceService.ts
 * @journey-area src/renderer/src/call/fork_callMicrophone.ts
 * @journey-area src/renderer/src/settings/fork_VoiceServiceRow.tsx
 */

export type ServiceMessage = Record<string, unknown> & { type: string };

/** One second of the stand-in's speech: a steady tone, as 24 kHz 16-bit mono PCM. */
const SECOND_OF_SPEECH = 48_000;

export class VoiceServiceStandIn {
  /** Every JSON message the app sent, over every call, in order. */
  readonly received: ServiceMessage[] = [];
  /** How many bytes of the microphone's sound the app sent. */
  soundBytes = 0;
  /** The path of each call's socket, in order. */
  readonly urls: string[] = [];
  /** Calls whose socket closed, whoever closed it. */
  closes = 0;
  /** What it asks of the window's microphone filter as a call opens. */
  filter = true;
  private server: WebSocketServer | undefined;
  private socket: WebSocket | undefined;
  private requests = 0;

  /** Starts listening on this computer and gives the address a call opens. */
  async start(): Promise<string> {
    const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    this.server = server;
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    server.on("connection", (socket, request) => {
      this.socket = socket;
      this.urls.push(request.url ?? "");
      socket.on("message", (data, binary) => {
        if (binary) {
          this.soundBytes += (data as Buffer).length;
          return;
        }
        const message = JSON.parse(String(data)) as ServiceMessage;
        this.received.push(message);
        if (message.type === "start") this.send({ type: "ready", filter: this.filter });
      });
      socket.on("close", () => {
        this.closes += 1;
      });
    });
    return `ws://127.0.0.1:${(server.address() as AddressInfo).port}/outside`;
  }

  private send(message: ServiceMessage): void {
    this.socket?.send(JSON.stringify(message));
  }

  /** The messages of one type the app sent, in order. */
  sent(type: string): ServiceMessage[] {
    return this.received.filter((message) => message.type === type);
  }

  /** The service wrote down what the person said. */
  hears(text: string): void {
    this.send({ type: "heard", text });
  }

  /** The service asks the first mate, and gives the id its result comes back under. */
  asks(request: string): string {
    const id = `voice-${++this.requests}`;
    this.send({ type: "work", id, request });
    return id;
  }

  /** The service reads `text` out: its sound for `seconds`, then its words. */
  says(text: string, seconds = 0.2): void {
    this.socket?.send(Buffer.alloc(Math.round(seconds * SECOND_OF_SPEECH), 1));
    this.send({ type: "said", text });
  }

  /** The service stops what is playing. */
  cuts(): void {
    this.send({ type: "cut" });
  }

  /** The person hung up at the service: it says so, then closes the call. */
  ends(): void {
    this.send({ type: "end" });
    this.socket?.close();
  }

  /** The service goes away, with every call still on it. */
  async stop(): Promise<void> {
    const server = this.server;
    if (!server) return;
    this.server = undefined;
    for (const client of server.clients) client.terminate();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
