import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BoundTool } from "../session/tools";
import { startListenerSender } from "./fork_listenerSender";
import {
  keepSentToolActivity,
  recordToolActivity,
  setToolActivity,
  watchTools,
} from "./toolActivity";

// SIDE-3's fork-tool-calls-to-listener part: each recorded call reaches the
// listener as an infinitary.tool.call OTLP log record, keys hidden.

const TOKEN = "listener-test-token-0123456789abcdef";
type Hit = { auth: string | undefined; url: string | undefined; body: unknown };

let server: Server;
let url: string;
let hits: Hit[];
let status: number;
let dir: string;
let tokenFile: string;
let stop: () => void;

beforeEach(async () => {
  hits = [];
  status = 200;
  dir = mkdtempSync(join(tmpdir(), "listener-"));
  tokenFile = join(dir, "sender.token");
  writeFileSync(tokenFile, `${TOKEN}\n`, { mode: 0o600 });
  server = createServer((req: IncomingMessage, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      hits.push({ auth: req.headers.authorization, url: req.url, body: JSON.parse(raw) });
      res.statusCode = status;
      res.end("{}");
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}/v1/logs`;
  setToolActivity(true);
});

afterEach(async () => {
  stop?.();
  setToolActivity(false);
  await new Promise((done) => server.close(done));
  rmSync(dir, { recursive: true, force: true });
});

function start(overrides: Partial<Parameters<typeof startListenerSender>[0]> = {}) {
  stop = startListenerSender({
    allowed: () => true,
    packaged: true,
    url,
    tokenFile,
    computer: "mini1",
    batchMs: 10,
    retryMs: [20],
    ...overrides,
  });
}

function call(over: Partial<Parameters<typeof recordToolActivity>[0]> = {}) {
  recordToolActivity({
    kind: "command",
    tool: "infinitary-axi",
    ran: "infinitary-axi tasks --limit 3",
    caller: "FORK-1171",
    started: Date.now() - 40,
    ok: true,
    returned: "3 tasks",
    ...over,
  });
}

async function until(done: () => boolean) {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
}

type LogBody = {
  resourceLogs: {
    scopeLogs: {
      logRecords: {
        body: { stringValue: string };
        attributes: { key: string; value: Record<string, string> }[];
      }[];
    }[];
  }[];
};
function firstHit(): Hit {
  const hit = hits[0];
  if (!hit) throw new Error("the listener received nothing");
  return hit;
}
function attributesOf(hit: Hit): Record<string, string> {
  const record = (hit.body as LogBody).resourceLogs[0]?.scopeLogs[0]?.logRecords[0];
  if (!record) throw new Error("the body holds no log record");
  return Object.fromEntries(
    record.attributes.map((a) => [a.key, Object.values(a.value)[0] as string]),
  );
}

describe("the listener sender", () => {
  it("sends a recorded call as an infinitary.tool.call log record with the bearer token", async () => {
    start();
    call();
    await until(() => hits.length > 0);
    expect(hits).toHaveLength(1);
    expect(firstHit().auth).toBe(`Bearer ${TOKEN}`);
    expect(firstHit().url).toBe("/v1/logs");
    const body = firstHit().body as LogBody;
    expect(body.resourceLogs[0]?.scopeLogs[0]?.logRecords[0]?.body.stringValue).toBe(
      "infinitary.tool.call",
    );
    expect(attributesOf(firstHit())).toMatchObject({
      "event.name": "infinitary.tool.call",
      "host.name": "mini1",
      "infinitary.caller": "FORK-1171",
      tool_name: "infinitary-axi",
      "process.command_line": "infinitary-axi tasks --limit 3",
      success: "true",
      // The names the listener's Sidecar filter and Sidecar's reader take.
      "fleet_shell.computer": "mini1",
      "fleet_shell.tool": "infinitary-axi",
      "fleet_shell.stdout": "3 tasks",
      "process.exit.code": "0",
    });
    expect(attributesOf(firstHit())["fleet_shell.call_id"]).toMatch(/^mini1-\d+-\d+$/);
  });

  it("sends a call another computer sent under that computer's name and its caller", async () => {
    start();
    keepSentToolActivity(
      {
        kind: "command",
        tool: "infinitary-axi",
        ran: "infinitary-axi tasks",
        args: "",
        returned: "1 task",
        outcome: "ok",
        at: Date.now(),
        durationMs: 12,
        argsOmitted: 0,
        returnedOmitted: 0,
        pictures: 0,
      },
      "FORK-9",
      "macbook",
    );
    await until(() => hits.length > 0);
    expect(attributesOf(firstHit())).toMatchObject({
      "host.name": "macbook",
      "infinitary.computer": "macbook",
      "fleet_shell.computer": "macbook",
      "infinitary.caller": "FORK-9",
    });
  });

  it("sends a failed call with success false", async () => {
    start();
    call({ ok: false, returned: "exit 2\nno such task" });
    await until(() => hits.length > 0);
    expect(attributesOf(firstHit())).toMatchObject({
      success: "false",
      "process.exit.code": "1",
      "fleet_shell.stdout": "exit 2\nno such task",
    });
  });

  it("hides keys in what leaves", async () => {
    start();
    const key = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEF";
    call({
      ran: `curl -H "Authorization: Bearer ${key}" https://x.test`,
      args: { token: key },
      returned: `Authorization: Bearer ${key}`,
    });
    await until(() => hits.length > 0);
    const sent = JSON.stringify(firstHit().body);
    expect(sent).not.toContain(key);
    expect(sent).not.toContain(TOKEN);
  });

  it("answers the call as before and asks again when the listener refuses", async () => {
    status = 401;
    start();
    const [tool] = watchTools(
      [
        {
          name: "report",
          label: "report",
          description: "",
          parameters: {},
          run: async () => ({ text: "3 tasks" }),
        } as unknown as BoundTool,
      ],
      "firstmate",
    );
    const output = await tool.run({}, undefined);
    expect(output.text).toBe("3 tasks");
    await until(() => hits.length >= 1);
    status = 200;
    await until(() => hits.length >= 2);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits.at(-1)?.auth).toBe(`Bearer ${TOKEN}`);
    expect(attributesOf(hits.at(-1) as Hit)).toMatchObject({ tool_name: "report" });
  });

  it("answers the call as before when nothing listens, and delivers it once the listener returns", async () => {
    const port = Number(new URL(url).port);
    await new Promise((done) => server.close(done));
    start();
    const [tool] = watchTools(
      [
        {
          name: "report",
          label: "report",
          description: "",
          parameters: {},
          run: async () => ({ text: "3 tasks" }),
        } as unknown as BoundTool,
      ],
      "firstmate",
    );
    expect((await tool.run({}, undefined)).text).toBe("3 tasks");
    // Past the first post (10 ms) so the listener is away when it is tried.
    await new Promise((r) => setTimeout(r, 60));
    await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
    await until(() => hits.length > 0);
    expect(attributesOf(firstHit())).toMatchObject({ tool_name: "report" });
  });

  it("keeps sending later calls after a failed send and a missing token", async () => {
    status = 503;
    start();
    call({ returned: "first" });
    await until(() => hits.length >= 1);
    status = 200;
    rmSync(tokenFile);
    await new Promise((r) => setTimeout(r, 80));
    writeFileSync(tokenFile, TOKEN, { mode: 0o600 });
    call({ returned: "later" });
    await until(() => JSON.stringify(hits).includes("later"));
    expect(JSON.stringify(hits.at(-1)?.body)).toContain("later");
  });

  it("sends nothing in a run that is not a packaged home", async () => {
    start({ packaged: false });
    call();
    await new Promise((r) => setTimeout(r, 150));
    expect(hits).toHaveLength(0);
  });

  it("holds no more than the newest 200 calls for a listener that is away", async () => {
    status = 503;
    start({ retryMs: [60] });
    for (let i = 0; i < 260; i++) call({ returned: `call ${i}` });
    await until(() => hits.length >= 1);
    status = 200;
    await until(() => hits.some((h) => JSON.stringify(h.body).includes("call 259")));
    const sent = JSON.stringify(hits.slice(1).map((h) => h.body));
    expect(sent).not.toContain('"call 0"');
  });

  it("sends nothing without a token file", async () => {
    rmSync(tokenFile);
    start();
    call();
    await new Promise((r) => setTimeout(r, 150));
    expect(hits).toHaveLength(0);
  });

  it("sends nothing where the organization allows no network", async () => {
    start({ allowed: () => false });
    call();
    await new Promise((r) => setTimeout(r, 150));
    expect(hits).toHaveLength(0);
  });

  it("drops a batch whose switch goes off after it was taken and before it posts", async () => {
    // allowed() runs after the token read and before the post, so the switch goes off exactly there.
    start({
      batchMs: 5,
      allowed: () => {
        setToolActivity(false);
        return true;
      },
    });
    call();
    await new Promise((r) => setTimeout(r, 200));
    expect(hits).toHaveLength(0);
  });

  it("sends nothing once the tool-activity setting is off", async () => {
    start({ batchMs: 80 });
    call();
    setToolActivity(false);
    call();
    await new Promise((r) => setTimeout(r, 250));
    expect(hits).toHaveLength(0);
  });
});
