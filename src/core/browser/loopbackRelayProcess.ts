import { connect, isIP, type Socket } from "node:net";

/**
 * The loopback relay's entry (docs/task-browser.md, "Installed browser
 * engines"): the one process that holds a task browser's connections to
 * programs on this computer, such as a task's dev server, so a command that
 * ends every program with a socket on that server's port, as
 * `lsof -ti tcp:PORT | xargs kill` does, ends this process and never the
 * app's own. Its connection guard decides what may be dialed; this process
 * only dials a loopback address it is told to and carries the bytes.
 *
 * The same file runs under Electron's `utilityProcess` in the app (reached
 * through `HostCapabilities.loopbackRelay`) and under a plain `fork` in
 * tests, so it speaks to whichever parent port it was given. It imports
 * nothing but Node itself, so a test forks it as it stands.
 *
 * Bytes travel as base64 text, since a forked child's channel carries JSON
 * and a utility process's carries structured clones: one form reads the
 * same over both.
 */

/** What the guard's side sends for one connection, by its id. */
export type RelayParentMessage =
  | { op: "dial"; id: number; host: string; port: number }
  | { op: "data"; id: number; data: string }
  | { op: "end"; id: number }
  | { op: "close"; id: number }
  | { op: "pause"; id: number }
  | { op: "resume"; id: number };

/** What this process answers for one connection, by its id. */
export type RelayChildMessage =
  | { op: "connected"; id: number }
  | { op: "failed"; id: number; code: string }
  | { op: "data"; id: number; data: string }
  | { op: "written"; id: number }
  | { op: "end"; id: number }
  | { op: "closed"; id: number };

type Port = {
  send: (message: RelayChildMessage) => void;
  listen: (listener: (message: RelayParentMessage) => void) => void;
};

function parentPort(): Port {
  const electronPort = (
    process as unknown as {
      parentPort?: {
        postMessage: (message: unknown) => void;
        on: (event: "message", listener: (event: { data: unknown }) => void) => void;
      };
    }
  ).parentPort;
  if (electronPort) {
    return {
      send: (message) => electronPort.postMessage(message),
      listen: (listener) =>
        electronPort.on("message", (event) => listener(event.data as RelayParentMessage)),
    };
  }
  if (process.send) {
    const send = process.send.bind(process);
    // A forked relay goes with the process that forked it.
    process.once("disconnect", () => process.exit(0));
    return {
      send: (message) => {
        send(message);
      },
      listen: (listener) =>
        process.on("message", (message) => listener(message as RelayParentMessage)),
    };
  }
  throw new Error("the loopback relay has no parent to answer");
}

/**
 * A loopback address written as an IP: the guard resolves a loopback name
 * itself and hands over only such an address, so anything else is refused
 * rather than dialed.
 */
function relayDials(host: string): boolean {
  if (isIP(host) === 4) return host.split(".")[0] === "127";
  if (isIP(host) === 6) return host === "::1" || /^::ffff:127\./i.test(host);
  return false;
}

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | undefined)?.code;
  return typeof code === "string" ? code : "EIO";
}

const port = parentPort();
const sockets = new Map<number, Socket>();

port.listen((message) => {
  const { id } = message;
  if (message.op === "dial") {
    if (sockets.has(id) || !relayDials(message.host)) {
      port.send({ op: "failed", id, code: "EACCES" });
      return;
    }
    const socket = connect({ host: message.host, port: message.port });
    sockets.set(id, socket);
    let connected = false;
    socket.once("connect", () => {
      connected = true;
      port.send({ op: "connected", id });
    });
    socket.on("data", (chunk: Buffer) =>
      port.send({ op: "data", id, data: chunk.toString("base64") }),
    );
    socket.on("end", () => port.send({ op: "end", id }));
    // A connection that never opened says why, so the guard can tell no
    // route from a refusal; one that had opened says only that it closed.
    socket.on("error", (error) => {
      if (!connected) port.send({ op: "failed", id, code: codeOf(error) });
    });
    socket.on("close", () => {
      if (sockets.get(id) === socket) sockets.delete(id);
      if (connected) port.send({ op: "closed", id });
    });
    return;
  }
  const socket = sockets.get(id);
  if (!socket) return;
  switch (message.op) {
    case "data":
      // Answered once the system took the bytes, so the guard's side holds
      // back a page that sends faster than the server reads.
      socket.write(Buffer.from(message.data, "base64"), () => port.send({ op: "written", id }));
      return;
    case "end":
      socket.end();
      return;
    case "close":
      sockets.delete(id);
      socket.destroy();
      return;
    case "pause":
      socket.pause();
      return;
    case "resume":
      socket.resume();
      return;
  }
});
