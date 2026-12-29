import { randomBytes } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createServer, connect as netConnect, type Server, type Socket } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { HostChildSpawner } from "../host";
import { loopbackPeers } from "../placed/loopbackCaller";
import { forkChildProcess } from "../sql/forkChildProcess";
import {
  type ConnectionGuardHandle,
  type GuardRefusal,
  startConnectionGuard,
} from "./connectionGuard";
import { LoopbackRelay } from "./loopbackRelay";

/**
 * A task browser's loopback relay (docs/task-browser.md, "Where a page may
 * go"): a stop such as `lsof -ti tcp:PORT | xargs kill` ends every program
 * the system lists with a socket on a task's server's port, and that list
 * must hold the relay, never the app's own process. The real guard carries
 * real connections to servers on this computer through the real helper
 * process, and the system's own socket table says who holds them.
 *
 * The guard's helper is upstream's local dial process since v0.8.23
 * (.capabilities/browser-loopback-relay.md, "Superseded"), so the guard's
 * cases hold that helper to the relay's promises; the fork's own relay class
 * keeps its loopback-only case until its files go.
 */

const HELPER_ENTRY = fileURLToPath(new URL("./localDialProcess.ts", import.meta.url));
const RELAY_ENTRY = fileURLToPath(new URL("./loopbackRelayProcess.ts", import.meta.url));

const open: { close: () => void }[] = [];

afterEach(() => {
  for (const item of open.splice(0).reverse()) item.close();
});

/** The real process forked from `entry`, with the number of each one it started. */
function relaySpawner(entry = HELPER_ENTRY): { spawner: HostChildSpawner; pids: number[] } {
  const real = forkChildProcess(entry);
  const pids: number[] = [];
  return {
    pids,
    spawner: {
      spawn: () => {
        const child = real.spawn();
        if (child.pid) pids.push(child.pid);
        open.push({ close: () => child.kill() });
        return child;
      },
    },
  };
}

/** A program on this computer that echoes every byte, with each connection it accepted. */
async function echoServer(): Promise<{ port: number; accepted: Socket[] }> {
  const accepted: Socket[] = [];
  const server: Server = createServer((socket) => {
    accepted.push(socket);
    socket.on("error", () => socket.destroy());
    socket.pipe(socket);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  open.push({
    close: () => {
      for (const socket of accepted) socket.destroy();
      server.close();
    },
  });
  return { port: (server.address() as { port: number }).port, accepted };
}

/** A loopback port nothing listens on: one the system just gave out and took back. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function guardWithRelay(
  spawner: HostChildSpawner,
  registered: readonly number[],
): Promise<{ guard: ConnectionGuardHandle; refused: GuardRefusal[] }> {
  const refused: GuardRefusal[] = [];
  const guard = await startConnectionGuard({
    onRefused: (refusal) => refused.push(refusal),
    lookup: async () => [],
    local: (host, port) => host === "127.0.0.1" && registered.includes(port),
    localDialProcess: spawner,
  });
  open.push(guard);
  return { guard, refused };
}

const signIn = (guard: ConnectionGuardHandle): string =>
  `Proxy-Authorization: Basic ${Buffer.from(`${guard.username}:${guard.password}`).toString("base64")}\r\n`;

/** A tunnel through the guard to a port on this computer, as Chrome opens one for a live socket. */
async function tunnel(guard: ConnectionGuardHandle, port: number): Promise<Socket> {
  const socket = netConnect({ host: guard.host, port: guard.port });
  open.push({ close: () => socket.destroy() });
  socket.write(
    `CONNECT 127.0.0.1:${port} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${signIn(guard)}\r\n`,
  );
  const head = await new Promise<string>((resolve, reject) => {
    let text = "";
    const onData = (data: Buffer): void => {
      text += data.toString("latin1");
      if (!text.includes("\r\n\r\n")) return;
      socket.off("data", onData);
      resolve(text);
    };
    socket.on("data", onData);
    socket.once("error", reject);
    socket.once("close", () => resolve(text));
  });
  expect(head).toBe("HTTP/1.1 200 Connection Established\r\n\r\n");
  return socket;
}

/** Sends the bytes through the tunnel and answers what came back once as many arrived. */
async function echoed(socket: Socket, bytes: Buffer): Promise<Buffer> {
  const back: Buffer[] = [];
  let length = 0;
  const done = new Promise<Buffer>((resolve, reject) => {
    socket.on("data", (data: Buffer) => {
      back.push(data);
      length += data.length;
      if (length >= bytes.length) resolve(Buffer.concat(back));
    });
    socket.once("error", reject);
    socket.once("close", () => resolve(Buffer.concat(back)));
  });
  socket.write(bytes);
  return done;
}

/** The programs holding the guard's side of the server's newest connection, from the system's table. */
async function holders(server: { port: number; accepted: Socket[] }): Promise<number[] | null> {
  const newest = server.accepted.at(-1);
  if (!newest?.remotePort) return null;
  return loopbackPeers({ clientPort: newest.remotePort, serverPort: server.port });
}

describe("a task browser's loopback relay", () => {
  it("holds a page's live connection to a program on this computer in the relay, never in the guard's own process", async () => {
    const relay = relaySpawner();
    const server = await echoServer();
    const { guard } = await guardWithRelay(relay.spawner, [server.port]);
    const socket = await tunnel(guard, server.port);
    // A mebibyte crosses in both directions intact, whatever the chunks.
    const sent = randomBytes(1024 * 1024);
    expect((await echoed(socket, sent)).equals(sent)).toBe(true);
    expect(await holders(server)).toEqual(relay.pids);
    expect(relay.pids).toHaveLength(1);
  });

  it("ends only the page's connections when the relay is ended, and carries the next one in a fresh relay", async () => {
    const relay = relaySpawner();
    const server = await echoServer();
    const { guard } = await guardWithRelay(relay.spawner, [server.port]);
    const first = await tunnel(guard, server.port);
    expect((await echoed(first, Buffer.from("ping"))).toString()).toBe("ping");
    const [ended] = relay.pids;
    if (ended === undefined) throw new Error("no relay started");
    // What `lsof -ti tcp:PORT | xargs kill` sends every holder of the port.
    process.kill(ended, "SIGTERM");
    await new Promise((resolve) => first.once("close", resolve));
    const second = await tunnel(guard, server.port);
    expect((await echoed(second, Buffer.from("again"))).toString()).toBe("again");
    expect(relay.pids).toHaveLength(2);
    expect(relay.pids[1]).not.toBe(ended);
    expect(await holders(server)).toEqual([relay.pids[1]]);
  });

  it("carries a plain http page through the relay, and drops the request at a port nothing listens on", async () => {
    const relay = relaySpawner();
    const web = createHttpServer((request, response) => {
      const body = `${request.method} ${request.url}`;
      response.writeHead(200, { "content-type": "text/plain", "content-length": body.length });
      response.end(body);
    });
    await new Promise<void>((resolve) => web.listen(0, "127.0.0.1", resolve));
    open.push({ close: () => web.close() });
    const port = (web.address() as { port: number }).port;
    const closed = await freePort();
    const { guard, refused } = await guardWithRelay(relay.spawner, [port, closed]);
    const ask = async (target: number): Promise<string> => {
      const socket = netConnect({ host: guard.host, port: guard.port });
      open.push({ close: () => socket.destroy() });
      socket.write(
        `GET http://127.0.0.1:${target}/live HTTP/1.1\r\nHost: 127.0.0.1:${target}\r\n${signIn(guard)}\r\n`,
      );
      let text = "";
      await new Promise<void>((resolve) => {
        socket.on("data", (data: Buffer) => {
          text += data.toString();
          if (text.endsWith("GET /live")) resolve();
        });
        socket.once("close", () => resolve());
      });
      return text;
    };
    const page = await ask(port);
    expect(page).toMatch(/^HTTP\/1\.1 200 /);
    expect(page.endsWith("GET /live")).toBe(true);
    expect(await ask(closed)).toBe("");
    expect(refused.map(({ host, kind }) => `${kind} ${host}`)).toEqual(["unreachable 127.0.0.1"]);
    expect(relay.pids).toHaveLength(1);
  });

  it("dials only a loopback address, refusing any other undialed", async () => {
    const relay = relaySpawner(RELAY_ENTRY);
    const server = await echoServer();
    const loopback = new LoopbackRelay(relay.spawner);
    open.push(loopback);
    // The unspecified address, which a Mac or Linux carries to a server
    // here when dialed: only the refusal keeps it from connecting.
    const socket = loopback.connect("0.0.0.0", server.port);
    const answer = await new Promise((resolve) => {
      socket.once("connect", () => resolve("connected"));
      socket.once("error", (error: NodeJS.ErrnoException) => resolve(error.code));
    });
    expect(answer).toBe("EACCES");
    expect(server.accepted).toEqual([]);
  });
});
