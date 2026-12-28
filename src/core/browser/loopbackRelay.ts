import { Duplex } from "node:stream";
import type { HostChildProcess, HostChildSpawner } from "../host";
import type { RelayChildMessage, RelayParentMessage } from "./loopbackRelayProcess";

/**
 * A task browser's loopback relay (docs/task-browser.md, "Where a page may
 * go"): its connection guard's way to a program on this computer, such
 * as a task's dev server, through a process of its own
 * (./loopbackRelayProcess.ts), so the app's own process never holds a
 * socket on that program's port. A crewmate that stops its server with a
 * command ending every program with a socket on the port, as
 * `lsof -ti tcp:PORT | xargs kill` does, then ends the relay and the
 * page's connections to that server, never the app.
 *
 * The process starts on the first dial and stops with `close`. One that
 * ends meanwhile ends every connection it carried, and the next dial starts
 * a fresh one.
 */
export class LoopbackRelay {
  private running?: { child: HostChildProcess; sockets: Map<number, RelayedSocket> };
  private next = 1;
  private closed = false;

  constructor(private readonly spawner: HostChildSpawner) {}

  /**
   * A connection to a loopback address and port through the relay: it
   * emits `connect` once the relay reached the program, or `error` with the
   * system's code when it could not.
   */
  connect(address: string, port: number): Duplex {
    const id = this.next++;
    const relay = this.closed ? undefined : this.start();
    const socket = new RelayedSocket(
      (message) => relay?.child.postMessage(message),
      () => relay?.sockets.delete(id),
      id,
    );
    if (!relay) {
      process.nextTick(() => socket.relayEnded());
      return socket;
    }
    relay.sockets.set(id, socket);
    relay.child.postMessage({ op: "dial", id, host: address, port } satisfies RelayParentMessage);
    return socket;
  }

  /** Stops the relay and every connection it carries; a later dial is refused. */
  close(): void {
    this.closed = true;
    const running = this.running;
    this.running = undefined;
    if (!running) return;
    for (const socket of [...running.sockets.values()]) socket.destroy();
    running.child.kill();
  }

  private start(): LoopbackRelay["running"] {
    if (this.running) return this.running;
    let child: HostChildProcess;
    try {
      child = this.spawner.spawn();
    } catch {
      return undefined;
    }
    const running = { child, sockets: new Map<number, RelayedSocket>() };
    child.onMessage((message) => {
      const heard = message as RelayChildMessage;
      if (typeof heard?.id === "number") running.sockets.get(heard.id)?.heard(heard);
    });
    child.onExit(() => {
      if (this.running === running) this.running = undefined;
      const carried = [...running.sockets.values()];
      running.sockets.clear();
      for (const socket of carried) socket.relayEnded();
    });
    this.running = running;
    return running;
  }
}

/**
 * One connection the relay carries, as a socket-like stream for the guard:
 * what the guard writes goes to the relay, and each write completes once
 * the relay's socket took it; what the program sends arrives here, and the
 * relay pauses reading while this side holds more than it can buffer.
 * Like a socket from `net.connect`, it ends its own writing once the
 * program ended (`allowHalfOpen` false).
 */
class RelayedSocket extends Duplex {
  private connected = false;
  private paused = false;
  /** The program ended its side: the relay's `closed` after it waits for this side to read the rest. */
  private ended = false;
  private readonly writes: (() => void)[] = [];

  constructor(
    private readonly send: (message: RelayParentMessage) => void,
    private readonly forget: () => void,
    private readonly id: number,
  ) {
    super({ allowHalfOpen: false });
  }

  heard(message: RelayChildMessage): void {
    switch (message.op) {
      case "connected":
        this.connected = true;
        this.emit("connect");
        return;
      case "failed":
        this.fail(message.code);
        return;
      case "data":
        if (!this.push(Buffer.from(message.data, "base64")) && !this.paused) {
          this.paused = true;
          this.send({ op: "pause", id: this.id });
        }
        return;
      case "written":
        this.writes.shift()?.();
        return;
      case "end":
        this.ended = true;
        this.push(null);
        return;
      case "closed":
        this.forget();
        // What the program sent before it closed is still read to its end.
        if (this.ended && !this.readableEnded) this.once("end", () => this.destroy());
        else this.destroy();
        return;
    }
  }

  /**
   * The relay process ended. A connection still opening fails as a reset
   * one does, which the guard reads as an address that did not answer,
   * never as one with no route, and goes on to its next address through a
   * fresh relay; an open one closes without an error event, as the guard
   * and an http request read a closed socket.
   */
  relayEnded(): void {
    if (this.destroyed) return;
    if (this.connected) this.destroy();
    else this.fail("ECONNRESET");
  }

  /**
   * Fails a connection still opening with the system's code. An error event
   * nobody listens for would throw in the process that holds the core, so
   * without a listener it only closes.
   */
  private fail(code: string): void {
    if (this.listenerCount("error") === 0) this.destroy();
    else this.destroy(Object.assign(new Error(`connect ${code}`), { code }));
  }

  override _read(): void {
    if (!this.paused) return;
    this.paused = false;
    this.send({ op: "resume", id: this.id });
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, callback: () => void): void {
    this.writes.push(callback);
    this.send({ op: "data", id: this.id, data: chunk.toString("base64") });
  }

  override _final(callback: () => void): void {
    this.send({ op: "end", id: this.id });
    callback();
  }

  override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
    this.forget();
    this.send({ op: "close", id: this.id });
    this.writes.length = 0;
    callback(error);
  }
}
