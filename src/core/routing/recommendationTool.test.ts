import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AccountUseWhen } from "@shared/accountUseWhen";
import type { QuotaSnapshotView } from "@shared/quota";
import type { RecommendationToolSetting } from "@shared/recommendationTool";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { requestDeadlinesOnLoadClock, unitLoadClock } from "../../../tests/helpers/budgets";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { type AccountPool, AccountSelector } from "./accountRouter";
import type { PlacedWorkScores } from "./placedWork";
import { RecommendationTool } from "./recommendationTool";

beforeEach(() => requestDeadlinesOnLoadClock(unitLoadClock()));

/**
 * FORK-223 part ask-my-tool: the captain's Recommendation tool ranks the
 * accounts of a provider before the pick; its first allowed account wins over
 * the usual ranking, and a silent, slow or failing tool leaves the usual one.
 * The tool here is a real local server or a real program, never a stand-in.
 */

const PROVIDER = "openai-codex";

function reading(rows: Record<string, number>): QuotaSnapshotView {
  return {
    generatedAt: "2026-08-19T12:00:00Z",
    fetchedAt: Date.parse("2026-08-19T12:00:00Z"),
    providers: Object.entries(rows).map(([accountId, percent]) => ({
      provider: "codex",
      label: "Codex",
      accountId,
      accountLabel: accountId,
      status: "ok" as const,
      stale: false,
      windows: [
        { id: "weekly", label: "weekly", percentRemaining: percent, windowSeconds: 604800 },
      ],
    })),
  };
}

type Options = {
  setting: RecommendationToolSetting;
  /** Account ids; each label is its id with a capital, as a person names it. */
  accounts?: string[];
  disabled?: string[];
  rules?: Record<string, AccountUseWhen>;
  pinned?: string;
  agents?: Record<string, number>;
};

/** Work has the roomiest reading, so the usual ranking picks it whatever the tool says. */
const PERCENT = { work: 90, spare: 50, side: 30 };

function setup(options: Options) {
  let now = Date.parse("2026-08-19T12:00:00Z");
  let setting = options.setting;
  const ids = options.accounts ?? ["work", "spare", "side"];
  const pool: AccountPool = {
    list: (providerId) =>
      ids
        .map((id) => ({
          id,
          providerId: PROVIDER,
          label: id.charAt(0).toUpperCase() + id.slice(1),
          enabled: !options.disabled?.includes(id),
        }))
        .filter((account) => providerId === undefined || account.providerId === providerId),
    pinnedAccount: () => options.pinned,
    connectedSync: () => true,
    withheldReason: () => undefined,
    markSelected: () => {},
  };
  const tool = new RecommendationTool({ setting: () => setting, now: () => now });
  const selector = new AccountSelector({
    pool,
    recommendation: tool,
    useWhen: {
      rule: (key) => options.rules?.[key],
      preferEnd: () => undefined,
      baseline: () => undefined,
      keepBaseline: () => {},
      agentsOn: (key) => options.agents?.[key] ?? 0,
      hereNow: () => false,
      lastHereAt: () => undefined,
    },
    placedWork: {
      score: () => undefined,
      prepare: async (rows: unknown[]) => ({ work: [], samples: [], readings: rows }),
    } as unknown as PlacedWorkScores,
    quota: { latest: () => reading(PERCENT) },
    flagshipAccountId: () => null,
    decisions: new DecisionStore(openInMemoryDatabase()),
    now: () => now,
  });
  return {
    selector,
    tool,
    advance: (ms: number) => {
      now += ms;
    },
    use: (next: RecommendationToolSetting) => {
      setting = next;
    },
    pick: (task: string) => selector.selectForSpawn(task, PROVIDER, { model: "gpt-6" }),
  };
}

/** The reasons the newest account decision for a task recorded. */
function reasonsOf(selector: AccountSelector, task: string): string[] {
  const decisions = (
    selector as unknown as {
      options: { decisions: { db: { prepare(sql: string): { get(id: string): unknown } } } };
    }
  ).options.decisions;
  const row = decisions.db
    .prepare("SELECT reasons_json FROM decisions WHERE kind = 'account' AND task_id = ?")
    .get(task) as { reasons_json: string };
  return JSON.parse(row.reasons_json);
}

type Seen = { count: number; bodies: unknown[] };

async function listen(
  answer: (body: unknown) => { status?: number; text?: string; hang?: boolean },
): Promise<{ url: string; seen: Seen; server: Server }> {
  const seen: Seen = { count: 0, bodies: [] };
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk) => {
      text += chunk;
    });
    request.on("end", () => {
      seen.count += 1;
      const body = JSON.parse(text) as unknown;
      seen.bodies.push(body);
      const out = answer(body);
      if (out.hang) return;
      response.statusCode = out.status ?? 200;
      response.end(out.text ?? "[]");
    });
  });
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/recommend`, seen, server };
}

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

async function toolServer(answer: Parameters<typeof listen>[0]) {
  const made = await listen(answer);
  closers.push(() => made.server.closeAllConnections?.());
  closers.push(() => made.server.close());
  return made;
}

describe("Recommendation tool in the account pick", () => {
  it("picks the first allowed account the tool names over the usual ranking, sending no credential", async () => {
    const tool = await toolServer(() => ({ text: '["Side", "spare"]' }));
    const { selector, pick } = setup({
      setting: { kind: "http", url: tool.url, allowPlainHttp: true },
    });
    // Work has the roomiest reading, so without the tool it wins.
    expect(await pick("t1")).toBe("side");
    expect(tool.seen.bodies).toEqual([
      {
        provider: PROVIDER,
        accounts: [
          { label: "Work", key: "work" },
          { label: "Spare", key: "spare" },
          { label: "Side", key: "side" },
        ],
        work: "crew",
      },
    ]);
    expect(reasonsOf(selector, "t1")).toEqual(
      expect.arrayContaining([
        "my tool recommended: Side, Spare",
        "picked Side: first allowed account my tool recommended",
      ]),
    );
  });

  it("never picks an account Pause or an agent cap leaves out, though the tool names it first", async () => {
    const tool = await toolServer(() => ({ text: '["work", "spare", "side"]' }));
    const capped: AccountUseWhen = { use: "rules", when: [{ k: "agents", max: 1 }] };
    const { pick } = setup({
      setting: { kind: "http", url: tool.url, allowPlainHttp: true },
      disabled: ["work"],
      rules: { spare: capped },
      agents: { spare: 1 },
    });
    expect(await pick("t1")).toBe("side");
  });

  it("leaves the usual ranking, and says so, when the tool answers an error, no list or an empty body", async () => {
    for (const answer of [
      { status: 500, text: "boom" },
      { text: "not json" },
      { text: '{"accounts":["side"]}' },
      { text: "" },
    ]) {
      const tool = await toolServer(() => answer);
      const { selector, pick } = setup({
        setting: { kind: "http", url: tool.url, allowPlainHttp: true },
      });
      expect(await pick("t1")).toBe("work");
      expect(reasonsOf(selector, "t1").join("\n")).toMatch(
        /my tool gave no usable answer \((failed|silent)\)/,
      );
    }
  });

  it("leaves the usual ranking when the tool misses its 2 seconds", async () => {
    const tool = await toolServer(() => ({ hang: true }));
    const { selector, pick } = setup({
      setting: { kind: "http", url: tool.url, allowPlainHttp: true },
    });
    expect(await pick("t1")).toBe("work");
    expect(reasonsOf(selector, "t1")).toContain(
      "my tool gave no usable answer (slow); the usual ranking decides",
    );
  });

  it("asks at most once per provider in 30 seconds, then again", async () => {
    const tool = await toolServer(() => ({ text: '["side"]' }));
    const { pick, advance } = setup({
      setting: { kind: "http", url: tool.url, allowPlainHttp: true },
    });
    await pick("t1");
    advance(29_000);
    await pick("t2");
    expect(tool.seen.count).toBe(1);
    advance(2_000);
    await pick("t3");
    expect(tool.seen.count).toBe(2);
  });

  it("sends nothing to a plain http address until its switch is on", async () => {
    const tool = await toolServer(() => ({ text: '["side"]' }));
    const {
      tool: client,
      selector,
      pick,
    } = setup({
      setting: { kind: "http", url: tool.url, allowPlainHttp: false },
    });
    expect(await pick("t1")).toBe("work");
    expect(tool.seen.count).toBe(0);
    expect(client.last(PROVIDER)?.outcome).toBe("refused");
    expect(reasonsOf(selector, "t1").join("\n")).toContain("(refused)");
  });

  it("reports how its last answer for each provider went, for a row to say why", async () => {
    const tool = await toolServer(() => ({ status: 500 }));
    const {
      tool: client,
      pick,
      use,
    } = setup({
      setting: { kind: "http", url: tool.url, allowPlainHttp: true },
    });
    await pick("t1");
    expect(client.outcomes()).toEqual({ [PROVIDER]: "failed" });
    use({ kind: "none" });
    expect(client.outcomes()).toEqual({});
  });

  it("asks nothing when no tool is set", async () => {
    const { tool, pick } = setup({ setting: { kind: "none" } });
    expect(await pick("t1")).toBe("work");
    expect(tool.last(PROVIDER)).toBeUndefined();
  });

  it("runs a command as given with no shell and no arguments, the request on its standard input", async () => {
    const dir = mkdtempSync(join(tmpdir(), "recommend-"));
    closers.push(() => rmSync(dir, { recursive: true, force: true }));
    const program = join(dir, "pick tool.sh");
    // The path holds a space, which a shell would split.
    writeFileSync(
      program,
      `#!/bin/sh\ncat > "${join(dir, "request.json")}"\necho "$# args" > "${join(dir, "args.txt")}"\necho '["side"]'\n`,
    );
    chmodSync(program, 0o755);
    const { pick } = setup({ setting: { kind: "command", path: program } });
    expect(await pick("t1")).toBe("side");
    expect(JSON.parse(readFileSync(join(dir, "request.json"), "utf8"))).toMatchObject({
      provider: PROVIDER,
      work: "crew",
    });
    expect(readFileSync(join(dir, "args.txt"), "utf8").trim()).toBe("0 args");
  });

  it("leaves the usual ranking within its 2 seconds when the command's child outlives them", async () => {
    const dir = mkdtempSync(join(tmpdir(), "recommend-"));
    closers.push(() => rmSync(dir, { recursive: true, force: true }));
    const program = join(dir, "slow.sh");
    // The child keeps the program's output open after the script itself is stopped.
    writeFileSync(program, "#!/bin/sh\nsleep 30 &\nwait\n");
    chmodSync(program, 0o755);
    const { selector, pick } = setup({ setting: { kind: "command", path: program } });
    const started = Date.now();
    expect(await pick("t1")).toBe("work");
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(reasonsOf(selector, "t1")).toContain(
      "my tool gave no usable answer (slow); the usual ranking decides",
    );
  });

  it("leaves the usual ranking when the command fails or is not there", async () => {
    const dir = mkdtempSync(join(tmpdir(), "recommend-"));
    closers.push(() => rmSync(dir, { recursive: true, force: true }));
    const program = join(dir, "bad.sh");
    writeFileSync(program, "#!/bin/sh\necho '[\"side\"]'\nexit 3\n");
    chmodSync(program, 0o755);
    for (const path of [program, join(dir, "missing.sh")]) {
      const { pick } = setup({ setting: { kind: "command", path } });
      expect(await pick("t1")).toBe("work");
    }
  });
});

describe("The condition Only when my tool recommends it", () => {
  const needsTool: AccountUseWhen = { use: "rules", when: [{ k: "tool" }] };

  it("serves an account only while the tool names it, whatever the usual ranking says", async () => {
    // Work holds the condition and has the roomiest reading.
    const listed = await toolServer(() => ({ text: '["Work"]' }));
    const yes = setup({
      setting: { kind: "http", url: listed.url, allowPlainHttp: true },
      rules: { work: needsTool },
    });
    expect(await yes.pick("t1")).toBe("work");

    const other = await toolServer(() => ({ text: '["spare"]' }));
    const no = setup({
      setting: { kind: "http", url: other.url, allowPlainHttp: true },
      rules: { work: needsTool },
    });
    expect(await no.pick("t1")).toBe("spare");
    expect(reasonsOf(no.selector, "t1")).toContain(
      "skipped Work: its Use when rule (only when my tool recommends it: it did not name this account)",
    );
  });

  it("skips a conditioned account while the tool is silent or unset, and says which", async () => {
    const down = await toolServer(() => ({ status: 503 }));
    const silent = setup({
      setting: { kind: "http", url: down.url, allowPlainHttp: true },
      rules: { work: needsTool },
    });
    expect(await silent.pick("t1")).toBe("spare");
    expect(reasonsOf(silent.selector, "t1").join("\n")).toContain(
      "only when my tool recommends it: it gave no answer",
    );

    const unset = setup({ setting: { kind: "none" }, rules: { work: needsTool } });
    expect(await unset.pick("t1")).toBe("spare");
    expect(reasonsOf(unset.selector, "t1").join("\n")).toContain(
      "only when my tool recommends it: no tool is set",
    );
  });

  it("shows a row the tool's last word however old, while a pick asks again after 30 seconds", async () => {
    const tool = await toolServer(() => ({ text: '["work"]' }));
    const { pick, advance, selector } = setup({
      setting: { kind: "http", url: tool.url, allowPlainHttp: true },
      rules: { work: needsTool },
    });
    expect(await pick("t1")).toBe("work");
    advance(31_000);
    // The row's read shows the tool's last word, however old, while a pick asks again.
    expect(selector.ruleStates().work?.ok).toBe(true);
    expect(await pick("t2")).toBe("work");
    expect(tool.seen.count).toBe(2);
  });

  it("lets Prefer for crew work win over the tool's list", async () => {
    const tool = await toolServer(() => ({ text: '["side"]' }));
    const { pick } = setup({
      setting: { kind: "http", url: tool.url, allowPlainHttp: true },
      pinned: "spare",
    });
    expect(await pick("t1")).toBe("spare");
  });

  it("lets Prefer win over the list for an account that holds the condition", async () => {
    const tool = await toolServer(() => ({ text: '["side"]' }));
    const { pick } = setup({
      setting: { kind: "http", url: tool.url, allowPlainHttp: true },
      rules: { spare: needsTool },
      pinned: "spare",
    });
    expect(await pick("t1")).toBe("spare");
  });

  it("passes the condition outside a pick until the tool has a fresh answer, as a hold and a running turn read it", async () => {
    const tool = await toolServer(() => ({ text: '["side"]' }));
    const { selector, pick, advance } = setup({
      setting: { kind: "http", url: tool.url, allowPlainHttp: true },
      rules: { work: needsTool },
    });
    const who = { kind: "crew" as const };
    // Nothing has asked yet, so the account is not ruled out before a pick can ask.
    expect(selector.ruleVerdict("work", who).ok).toBe(true);
    expect(await pick("t1")).toBe("side");
    expect(selector.ruleVerdict("work", who).ok).toBe(false);
    // A turn long after the last ask is not cut off by an answer nobody renewed.
    advance(31_000);
    expect(selector.ruleVerdict("work", who).ok).toBe(true);
  });
});
