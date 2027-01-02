import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ObserveSessionDetail } from "@shared/observe";
import { afterEach, beforeEach, expect, it } from "vitest";
import { cardTableRecord } from "../../../tests/helpers/connectorRecord";
import { connectorHandlers } from "../dispatcher/connectorHandlers";
import { parseClaudeTranscript } from "../observe/claudeTranscript";
import { OBSERVE_DISABLED_MESSAGE } from "../observe/gate";
import { parseSessionJsonl } from "../observe/transcript";
import { statusOf } from "./fork_statusTool";
import { startHomeConnector } from "./homeConnector";

/**
 * Programs read the first mate's database and logs through a shell to learn
 * its state and why a reply failed; `first_mate_status` answers that in one
 * read-only call, behind a switch that is on by default (docs/connector.md,
 * "The first mate's status").
 */

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-status-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const jsonl = (lines: unknown[]) => `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;

/** Lines as the Pi seat writes them: a compaction, a request carrying 190k tokens, a failed reply. */
const PI_FAILED = jsonl([
  { type: "session", version: 3, id: "s1", timestamp: "2026-12-21T23:40:00.000Z" },
  {
    type: "message",
    id: "m1",
    timestamp: "2026-12-21T23:40:01.000Z",
    message: {
      role: "user",
      content: "[fm-op] context (not the user)\nquota: unknown\n\n[user]\nhello",
    },
  },
  { type: "compaction", id: "c1", timestamp: "2026-12-21T23:42:00.000Z", summary: "earlier work" },
  {
    type: "message",
    id: "m2",
    timestamp: "2026-12-21T23:42:03.000Z",
    message: {
      role: "assistant",
      content: [{ type: "text", text: "Working." }],
      provider: "anthropic",
      model: "claude-opus",
      usage: { input: 1_000, output: 400, cacheRead: 180_000, cacheWrite: 9_000 },
      stopReason: "error",
      errorMessage: "the conversation grew too long",
    },
  },
]);

/** One assistant line in the Claude seat's dialect, with the usage counts of its request. */
const claudeLine = (
  uuid: string,
  messageId: string,
  at: string,
  text: string,
  usage: Record<string, number>,
  extra: Record<string, unknown> = {},
) => ({
  type: "assistant",
  uuid,
  isSidechain: false,
  sessionId: "s1",
  timestamp: at,
  message: {
    id: messageId,
    role: "assistant",
    model: "claude-opus-4-1",
    content: [{ type: "text", text }],
    stop_reason: null,
    usage,
  },
  ...extra,
});

/** The same ending in the Claude seat's dialect: a reply whose request carried 117 tokens, then the client's API error line, which carries no counts. */
const CLAUDE_FAILED = jsonl([
  {
    type: "user",
    uuid: "u1",
    isSidechain: false,
    sessionId: "s1",
    timestamp: "2026-12-21T23:40:00.000Z",
    message: { role: "user", content: "hello" },
  },
  claudeLine("a1", "msg_1", "2026-12-21T23:41:00.000Z", "Working.", {
    input_tokens: 12,
    output_tokens: 40,
    cache_read_input_tokens: 100,
    cache_creation_input_tokens: 5,
  }),
  claudeLine(
    "a2",
    "msg_2",
    "2026-12-21T23:42:03.000Z",
    "API Error: 529 overloaded",
    { input_tokens: 0, output_tokens: 0 },
    { isApiErrorMessage: true, error: "overloaded" },
  ),
]);

const detailOf = (parsed: ReturnType<typeof parseSessionJsonl>): ObserveSessionDetail =>
  ({ status: "idle", model: parsed.model, turns: parsed.turns }) as ObserveSessionDetail;

function started(observe: (channel: string, args: unknown[]) => unknown) {
  const sent: { channel: string; args: unknown[] }[] = [];
  const { connector } = startHomeConnector({
    dataDir: dir,
    startTask: async () => ({ taskId: "none" }),
    note: () => ({}),
    record: cardTableRecord(() => []),
    raiseCard: () => {},
    withdrawCard: () => {},
    activity: () => {},
    integrations: { connectorsThrough: () => {}, changed: () => {} },
    consent: { setConnectorConsent: () => {} },
    emit: () => {},
    screens: {
      devices: () => [],
      homeName: () => "Office",
      ownName: "office",
      now: () => Date.parse("2026-12-21T23:42:00.000Z"),
    },
    style: () => "",
  });
  connector.bind(async (channel, args) => {
    sent.push({ channel, args });
    return observe(channel, args);
  });
  const rpc = (id: number, method: string, params: unknown = {}) =>
    JSON.stringify({ jsonrpc: "2.0", id, method, params });
  const call = async () =>
    JSON.parse(
      await connector.handle(
        "kiosk",
        rpc(2, "tools/call", { name: "first_mate_status", arguments: {} }),
      ),
    ).result;
  const allowed = async () => {
    await connector.handle("kiosk", rpc(1, "tools/list"));
    connector.allow("kiosk", [
      { name: "abilities", values: ["read"], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
  };
  // The Settings switch's own two requests, answered by the dispatcher's handlers.
  const handlers = connectorHandlers({ connector } as unknown as Parameters<
    typeof connectorHandlers
  >[0]);
  return { connector, sent, call, allowed, handlers };
}

it("answers a Pi record's state, model, context size, compactions and last error through the tool", async () => {
  const detail = detailOf(parseSessionJsonl(PI_FAILED));
  const { sent, call, allowed } = started(() => detail);
  await allowed();
  const result = await call();
  expect(JSON.parse(result.content[0].text)).toEqual({
    state: "idle",
    model: "anthropic/claude-opus",
    context_tokens: 190_000,
    compactions: 1,
    last_compaction_at: "2026-12-21T23:42:00.000Z",
    last_error: {
      at: "2026-12-21T23:42:03.000Z",
      text: "the conversation grew too long",
      since: "newest thing the first mate did",
    },
  });
  expect(sent).toEqual([{ channel: "inf:observe:detail", args: ["firstmate"] }]);
});

it("reads a Claude record's context size and API error the same way", () => {
  const status = statusOf(detailOf(parseClaudeTranscript(CLAUDE_FAILED)));
  expect(status.context_tokens).toBe(117);
  expect(status.last_error).toMatchObject({ since: "newest thing the first mate did" });
  expect(status.last_error?.text).toContain("529");
});

it("answers null for what the record does not hold, and says a session not opened yet", () => {
  expect(
    statusOf({ status: "none", model: null, turns: [] } as unknown as ObserveSessionDetail),
  ).toEqual({
    state: "no session yet",
    model: null,
    context_tokens: null,
    compactions: 0,
    last_compaction_at: null,
    last_error: null,
  });
});

it("tells a past error from a current one: a later reply of words or of tool calls alone ends it", () => {
  const error = {
    id: "e",
    at: Date.parse("2026-12-21T23:42:00.000Z"),
    kind: "error",
    text: "provider overloaded",
  } as const;
  const after = (kind: "assistant" | "tool") =>
    statusOf({
      status: "idle",
      model: null,
      turns: [error, { id: "n", at: error.at + 1000, kind, text: "next" }],
    } as ObserveSessionDetail).last_error?.since;
  expect(after("assistant")).toBe("later turns went on");
  expect(after("tool")).toBe("later turns went on");
});

it("answers in its own words that Observe is off when the build refuses its record", async () => {
  const { call, allowed } = started(() => {
    throw new Error(OBSERVE_DISABLED_MESSAGE);
  });
  await allowed();
  const result = await call();
  expect(result.isError).toBe(true);
  expect(result.content[0].text).toContain("The first mate's record is not readable here");
});

it("is on in a fresh home; the switch's own requests turn it off and on, and off refuses before any read", async () => {
  const first = started(() => detailOf(parseSessionJsonl(PI_FAILED)));
  expect(await first.handlers["inf:connector:status:get"]()).toEqual({ on: true });
  await first.allowed();
  expect(await first.handlers["inf:connector:status:set"](false)).toEqual({ on: false });
  const refused = await first.call();
  expect(refused.isError).toBe(true);
  expect(refused.content[0].text).toContain("Let programs read the first mate's status");
  expect(first.sent).toEqual([]);

  const second = started(() => detailOf(parseSessionJsonl(PI_FAILED)));
  expect(await second.handlers["inf:connector:status:get"]()).toEqual({ on: false });
  expect(await second.handlers["inf:connector:status:set"](true)).toEqual({ on: true });
  const file = JSON.parse(readFileSync(join(dir, "connector", "connector.json"), "utf8"));
  expect(file).not.toHaveProperty("statusOff");
});

it("reads a connector file from before the switch as on", async () => {
  const first = started(() => null);
  await first.handlers["inf:connector:status:set"](false);
  const file = join(dir, "connector", "connector.json");
  const kept = JSON.parse(readFileSync(file, "utf8"));
  delete kept.statusOff;
  writeFileSync(file, `${JSON.stringify(kept)}\n`);
  expect(await started(() => null).handlers["inf:connector:status:get"]()).toEqual({ on: true });
});
