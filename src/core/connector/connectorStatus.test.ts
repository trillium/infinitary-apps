import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ObserveSessionDetail } from "@shared/observe";
import { afterEach, beforeEach, expect, it } from "vitest";
import { cardTableRecord } from "../../../tests/helpers/connectorRecord";
import { OBSERVE_DISABLED_MESSAGE } from "../observe/gate";
import { startHomeConnector } from "./homeConnector";
import { statusOf } from "./statusTool";

/**
 * SCR-2263 fix 4 (brain-cvle2), the captain: "Launch them": Duet read the
 * first mate's database and logs through a shell 52 times in a week, so a
 * read-only tool answers its state, model, context size and last error
 * (docs/connector.md, "The first mate's status"), behind a switch on by default.
 */

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-status-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const T0 = Date.parse("2026-12-21T23:42:00.000Z");
const base = { model: "anthropic/claude-opus", status: "idle" } as const;
const detail = (turns: ObserveSessionDetail["turns"], over: object = {}): ObserveSessionDetail =>
  ({ ...base, turns, ...over }) as ObserveSessionDetail;

// The 11:42 PM case in the review: a compaction, a request carrying 190k tokens, then a failed turn.
const THRASH = detail([
  { id: "1", at: T0, kind: "compaction", text: "context compacted" },
  { id: "2", at: T0 + 1000, kind: "assistant", text: "Working." },
  {
    id: "3",
    at: T0 + 2000,
    kind: "usage",
    text: "",
    usage: { input: 1_000, output: 400, cacheRead: 180_000, cacheWrite: 9_000 },
  },
  {
    id: "4",
    at: T0 + 3000,
    kind: "error",
    text: "autocompact_thrashing: the conversation grew too long",
  },
]);

function started(observe: (channel: string) => unknown) {
  const sent: string[] = [];
  const { connector } = startHomeConnector({
    dataDir: dir,
    note: () => ({}),
    record: cardTableRecord(() => []),
    raiseCard: () => {},
    withdrawCard: () => {},
    activity: () => {},
    integrations: { connectorsThrough: () => {}, changed: () => {} },
    consent: { setConnectorConsent: () => {} },
    emit: () => {},
    screens: { devices: () => [], homeName: () => "Office", ownName: "office", now: () => T0 },
    style: () => "",
  });
  connector.bind(async (channel) => {
    sent.push(channel);
    return observe(channel);
  });
  const rpc = (id: number, method: string, params: unknown = {}) =>
    JSON.stringify({ jsonrpc: "2.0", id, method, params });
  const call = async () => {
    const out = JSON.parse(
      await connector.handle(
        "kiosk",
        rpc(2, "tools/call", { name: "first_mate_status", arguments: {} }),
      ),
    );
    return out.result;
  };
  const allowed = async () => {
    await connector.handle("kiosk", rpc(1, "tools/list"));
    connector.allow("kiosk", [
      { name: "abilities", values: ["read"], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
  };
  return { connector, sent, call, allowed };
}

it("answers state, model, context size, compactions and the last error in one read-only call", async () => {
  const { sent, call, allowed } = started(() => THRASH);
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
      text: "autocompact_thrashing: the conversation grew too long",
      since: "newest thing the first mate did",
    },
  });
  expect(sent).toEqual(["inf:observe:detail"]);
});

it("answers null for what the record does not hold, and says a session not opened yet", () => {
  expect(statusOf(detail([], { status: "none", model: null }))).toEqual({
    state: "no session yet",
    model: null,
    context_tokens: null,
    compactions: 0,
    last_compaction_at: null,
    last_error: null,
  });
});

it("tells a past error from a current one by whether a later assistant turn followed", () => {
  const later = statusOf(
    detail([
      { id: "1", at: T0, kind: "error", text: "provider overloaded" },
      { id: "2", at: T0 + 1000, kind: "assistant", text: "Back." },
    ]),
  );
  expect(later.last_error).toEqual({
    at: "2026-12-21T23:42:00.000Z",
    text: "provider overloaded",
    since: "later turns went on",
  });
});

it("says Observe is off in words when the build refuses its record", async () => {
  const { call, allowed } = started(() => {
    throw new Error(OBSERVE_DISABLED_MESSAGE);
  });
  await allowed();
  const result = await call();
  expect(result.isError).toBe(true);
  expect(result.content[0].text).toContain("Observe is unavailable in this build");
});

it("is on in a fresh home, refuses with the switch's name once off, and keeps that across a restart", async () => {
  const first = started(() => THRASH);
  expect(first.connector.store.statusOn()).toBe(true);
  await first.allowed();
  first.connector.store.setStatusOn(false);
  const refused = await first.call();
  expect(refused.isError).toBe(true);
  expect(refused.content[0].text).toContain("Let programs read the first mate's status");
  expect(first.sent).toEqual([]);

  const second = started(() => THRASH);
  expect(second.connector.store.statusOn()).toBe(false);
  second.connector.store.setStatusOn(true);
  expect(started(() => THRASH).connector.store.statusOn()).toBe(true);
  expect(
    JSON.parse(readFileSync(join(dir, "connector", "connector.json"), "utf8")),
  ).not.toHaveProperty("statusOff");
});

it("reads a connector file from before the switch as on", () => {
  const first = started(() => THRASH);
  first.connector.store.setStatusOn(false);
  const file = join(dir, "connector", "connector.json");
  const kept = JSON.parse(readFileSync(file, "utf8"));
  delete kept.statusOff;
  writeFileSync(file, `${JSON.stringify(kept)}\n`);
  expect(started(() => THRASH).connector.store.statusOn()).toBe(true);
});
