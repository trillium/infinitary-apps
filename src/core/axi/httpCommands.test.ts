import { createServer, type IncomingMessage, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { refusedCommand } from "../connection/commandAdmission";
import { CaptainInvalid, type CaptainTool, type TaskTools } from "./channel";
import { answerHttpCommand, HTTP_COMMAND_MAX_BYTES, invokeOf } from "./httpCommands";

/**
 * The door's HTTP surface (docs/axi-commands.md, "Infinitary over HTTP"),
 * over a plain listener with a stand-in for the captain's tool: the door
 * that hands the tool over is `captainCommands.test.ts`'s.
 */

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
});

/** Every request the stand-in tool was asked, in order. */
type Asked = { op: string; input: unknown }[];

function standIn(asked: Asked): CaptainTool {
  return {
    "captain.request": async (input) => {
      asked.push({ op: "captain.request", input });
      if (input.channel === "inf:bad") throw new CaptainInvalid("inf:bad: argument 1 is wrong");
      if (input.channel === "inf:no") throw new Error("inf:no is answered only in the window.");
      return { value: { echoed: input.args } };
    },
    "captain.channels": async (input) => {
      asked.push({ op: "captain.channels", input });
      if (input.channel === undefined)
        return {
          channels: [
            { channel: "inf:cards", effect: "read", args: 0 },
            { channel: "inf:cards:act", effect: "change", args: 4 },
          ],
        };
      if (input.channel !== "inf:cards") throw new CaptainInvalid(`${input.channel} is not one`);
      return { channel: "inf:cards", effect: "read", required: 0, args: [] };
    },
    "captain.watch": async () => ({}),
    "captain.connector": async () => ({}),
    "captain.connector-listen": async () => ({ epoch: "", lines: [] }),
  };
}

/** A door: refusals first, as the connection's local door checks them, then the JSON surface. */
async function door(
  tools: TaskTools | { refused: string; help?: string },
  key = "right",
): Promise<number> {
  const server = createServer((incoming: IncomingMessage, response) => {
    if (refusedCommand(incoming, response, incoming.headers["x-infinitary-local-key"] === key))
      return;
    void answerHttpCommand(incoming, response, tools);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

type Reply = { status: number; type: string; body: unknown };

function ask(
  port: number,
  options: {
    method?: string;
    path?: string;
    body?: string;
    key?: string | null;
    headers?: Record<string, string>;
  } = {},
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const sent = request(
      {
        host: "127.0.0.1",
        port,
        method: options.method ?? "POST",
        path: options.path ?? "/command",
        headers: {
          ...(options.key === null ? {} : { "x-infinitary-local-key": options.key ?? "right" }),
          ...(options.body === undefined ? {} : { "content-type": "application/json" }),
          ...options.headers,
        },
      },
      (response) => {
        let text = "";
        response.on("data", (chunk: Buffer) => {
          text += chunk.toString("utf8");
        });
        response.on("end", () => {
          const type = String(response.headers["content-type"] ?? "");
          resolve({
            status: response.statusCode ?? 0,
            type,
            body: type.startsWith("application/json") ? JSON.parse(text) : text,
          });
        });
      },
    );
    sent.on("error", reject);
    sent.end(options.body);
  });
}

describe("Infinitary over HTTP", () => {
  it("sends one request as the socket's invoke frame names it and answers as its result does", async () => {
    const asked: Asked = [];
    const port = await door({ captain: standIn(asked) });
    const plain = await ask(port, {
      body: JSON.stringify({ channel: "inf:cards:act", args: ["card-1", "approve"] }),
    });
    expect(plain).toEqual({
      status: 200,
      type: "application/json; charset=utf-8",
      body: { ok: true, value: { echoed: ["card-1", "approve"] } },
    });
    const frame = await ask(port, {
      body: JSON.stringify({ t: "invoke", id: 7, channel: "inf:cards" }),
    });
    expect(frame.body).toEqual({ id: 7, ok: true, value: { echoed: [] } });
    expect(asked).toEqual([
      { op: "captain.request", input: { channel: "inf:cards:act", args: ["card-1", "approve"] } },
      { op: "captain.request", input: { channel: "inf:cards", args: [] } },
    ]);
  });

  it("lists every request a POST reaches, and one request's arguments", async () => {
    const port = await door({ captain: standIn([]) });
    const all = await ask(port, { method: "GET" });
    expect(all).toMatchObject({
      status: 200,
      body: {
        ok: true,
        actions: [
          { channel: "inf:cards", effect: "read", args: 0 },
          { channel: "inf:cards:act", effect: "change", args: 4 },
        ],
      },
    });
    const one = await ask(port, { method: "GET", path: "/command?channel=inf%3Acards" });
    expect(one.body).toEqual({
      ok: true,
      action: { channel: "inf:cards", effect: "read", required: 0, args: [] },
    });
    const unknown = await ask(port, { method: "GET", path: "/command?channel=inf%3Anone" });
    expect(unknown).toMatchObject({ status: 400, body: { ok: false, code: "VALIDATION_ERROR" } });
  });

  it("refuses a malformed ask with 400 before anything is sent, echoing a valid id", async () => {
    const asked: Asked = [];
    const port = await door({ captain: standIn(asked) });
    const cases: [string, string][] = [
      ["not json", "not JSON"],
      ["[1, 2]", "one request as an object"],
      ["{}", 'names no "channel"'],
      [JSON.stringify({ channel: "inf:cards", args: "x" }), '"args" is a list'],
      [JSON.stringify({ channel: "inf:cards", id: -1 }), '"id" is a number'],
      [JSON.stringify({ channel: "inf:cards", t: "result" }), '"t" is "invoke"'],
    ];
    for (const [body, words] of cases) {
      const reply = await ask(port, { body });
      expect(reply.status).toBe(400);
      expect(reply.body).toMatchObject({ ok: false, code: "VALIDATION_ERROR" });
      expect((reply.body as { error: string }).error).toContain(words);
    }
    const echoed = await ask(port, { body: JSON.stringify({ id: "a", args: [] }) });
    expect(echoed.body).toMatchObject({ id: "a", ok: false });
    expect(asked).toEqual([]);
  });

  it("answers the contract's refusal with 400 and the app's with 422", async () => {
    const port = await door({ captain: standIn([]) });
    const invalid = await ask(port, { body: JSON.stringify({ id: 1, channel: "inf:bad" }) });
    expect(invalid).toMatchObject({
      status: 400,
      body: { id: 1, ok: false, error: "inf:bad: argument 1 is wrong", code: "VALIDATION_ERROR" },
    });
    const refused = await ask(port, { body: JSON.stringify({ channel: "inf:no" }) });
    expect(refused).toMatchObject({
      status: 422,
      body: { ok: false, error: "inf:no is answered only in the window.", code: "REFUSED" },
    });
  });

  it("answers a body past its limit with 413", async () => {
    const port = await door({ captain: standIn([]) });
    const long = JSON.stringify({
      channel: "inf:cards",
      args: ["x".repeat(HTTP_COMMAND_MAX_BYTES)],
    });
    const reply = await ask(port, { body: long });
    expect(reply).toMatchObject({ status: 413, body: { ok: false, code: "VALIDATION_ERROR" } });
  });

  it("answers the door's refusal with 403, its words and its next step", async () => {
    const port = await door({ refused: "The command is off.", help: "Turn it on" });
    for (const reply of [
      await ask(port, { method: "GET" }),
      await ask(port, { body: JSON.stringify({ channel: "inf:cards" }) }),
    ])
      expect(reply).toMatchObject({
        status: 403,
        body: { ok: false, error: "The command is off.", code: "REFUSED", help: "Turn it on" },
      });
  });

  it("keeps the door's own refusals - a wrong key, a web page, another method - in JSON", async () => {
    const asked: Asked = [];
    const port = await door({ captain: standIn(asked) });
    const body = JSON.stringify({ channel: "inf:cards" });
    expect(await ask(port, { body, key: "wrong" })).toMatchObject({
      status: 401,
      body: { ok: false, code: "NO_CHANNEL" },
    });
    expect(await ask(port, { method: "GET", key: null })).toMatchObject({ status: 401 });
    expect(await ask(port, { body, headers: { origin: "https://example.com" } })).toMatchObject({
      status: 403,
      body: { ok: false, code: "NO_CHANNEL" },
    });
    expect(await ask(port, { method: "PUT", body })).toMatchObject({ status: 405 });
    expect(asked).toEqual([]);
  });

  it("leaves the launcher's form posts to the command's own text answers", async () => {
    const port = await door({ captain: standIn([]) }, "right");
    const reply = await ask(port, {
      key: "wrong",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "tool=infinitary-axi&arg=allowance",
    });
    expect(reply.status).toBe(401);
    expect(reply.type).toBe("text/plain; charset=utf-8");
    expect(reply.body).toContain("code: NO_CHANNEL");
  });
});

describe("invokeOf", () => {
  it("takes the socket's whole invoke frame and leaves its other fields", () => {
    expect(
      invokeOf({ t: "invoke", id: "x", channel: "inf:cards", args: [1], held: "abc" }),
    ).toEqual({ id: "x", channel: "inf:cards", args: [1] });
  });
});
