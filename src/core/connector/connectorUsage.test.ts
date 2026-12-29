import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { USAGE_SWITCH_OFF } from "@shared/usageNow";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { UsageStore } from "../storage/usageStore";
import { readUsageNow } from "../usage/usageNow";
import { Connector } from "./connector";

/**
 * FORK-1812: Duet reads how many crewmates work and each account's last call
 * as one MCP tool, `usage`, in the read ability, behind a Settings switch on
 * by default. The real connector and its kept file; the core's `inf:usage:now`
 * is answered by the real reader over a seeded ledger.
 */

const NOW = Date.UTC(2026, 11, 27, 1, 44, 29);
let dir: string;
let asked: string[];

function connector(): Connector {
  const db = freshDatabase();
  new UsageStore(db).record({
    taskId: "rot-148",
    accountId: "acct_3f0738d7ceca",
    model: { provider: "anthropic", id: "claude-opus-5-5" },
    usage: { input: 10, output: 5 },
    at: NOW - 3 * 60_000,
  });
  const made = new Connector({
    dataDir: dir,
    host: { note: () => ({}), holds: () => new Map() },
    raiseCard: () => {},
    withdrawCard: () => {},
  });
  made.bind(async (channel) => {
    asked.push(channel);
    if (channel === "inf:usage:now")
      return readUsageNow({
        db,
        now: NOW,
        counts: { working: 4, idle: 489, queued: 571 },
        working: [],
        known: [
          {
            id: "acct_3f0738d7ceca",
            provider: "claude",
            name: "mbcurtin@gmail.com",
            login: { email: "mbcurtin@gmail.com" },
          },
        ],
        computerName: () => "ultra",
      });
    if (channel === "inf:tasks:board") return { tasks: [] };
    throw new Error(`unstood channel ${channel}`);
  });
  return made;
}

const rpc = (id: number, method: string, params: unknown = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });

async function connected(abilities: ("read" | "answer")[] = ["read"]): Promise<Connector> {
  const made = connector();
  await made.handle("duet", rpc(1, "tools/list"));
  made.allow("duet", [
    { name: "abilities", values: abilities, changed: true },
    { name: "grants", values: [], changed: true },
  ]);
  return made;
}

async function call(made: Connector, name: string) {
  const out = JSON.parse(await made.handle("duet", rpc(2, "tools/call", { name, arguments: {} })));
  const result = out.result ?? out.error;
  const text = String(result.content?.[0]?.text ?? result.message);
  return result.isError === true || out.error !== undefined
    ? { refused: text }
    : { read: JSON.parse(text) };
}

const toolNames = async (made: Connector) =>
  (
    JSON.parse(await made.handle("duet", rpc(3, "tools/list"))).result.tools as {
      name: string;
    }[]
  ).map((one) => one.name);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-usage-"));
  asked = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the usage tool", () => {
  it("is served to a program allowed to read, and answers the crew and each account's last call", async () => {
    const made = await connected();
    expect(await toolNames(made)).toContain("usage");
    const { read } = await call(made, "usage");
    expect(read.crew).toMatchObject({ working: 4, idle: 489, queued: 571 });
    expect(read.accounts[0]).toMatchObject({
      account: "mbcurtin@gmail.com",
      model: "claude-opus-5-5",
      task: null,
      age_min: 3,
      calls_24h: 1,
    });
    expect(asked).toContain("inf:usage:now");
  });

  it("is not served to a program that was not allowed to read", async () => {
    const made = await connected(["answer"]);
    expect(await toolNames(made)).not.toContain("usage");
    expect((await call(made, "usage")).refused).toContain("was not allowed to read");
  });

  it("is not served to a program limited to one project, which would see every project's tasks", async () => {
    const made = await connected();
    made.tick("duet", { project: "p-acme" });
    expect(await toolNames(made)).not.toContain("usage");
    expect((await call(made, "usage")).refused).toContain("limited to one project");
    expect(asked).not.toContain("inf:usage:now");
  });
});

describe("the crew and account use switch", () => {
  it("is on in a new store and saves nothing while on", async () => {
    const made = await connected();
    expect(made.store.usageOn()).toBe(true);
    expect(readFileSync(join(dir, "connector", "connector.json"), "utf8")).not.toContain(
      "usageOff",
    );
  });

  it("when off, hides the tool, refuses its call naming the setting, and is kept across a restart", async () => {
    const made = await connected();
    made.store.setUsageOn(false);
    expect(await toolNames(made)).not.toContain("usage");
    expect((await call(made, "usage")).refused).toBe(USAGE_SWITCH_OFF);
    expect(asked).not.toContain("inf:usage:now");
    expect(connector().store.usageOn()).toBe(false);
    made.store.setUsageOn(true);
    expect(connector().store.usageOn()).toBe(true);
  });
});
