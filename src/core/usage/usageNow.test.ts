import { describe, expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { UsageStore } from "../storage/usageStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { type KnownAccount, readUsageNow } from "./usageNow";

// The captain's ask (FORK-1812): from Infinitary's own records, how many crewmates work now
// and, per inference account, when it was last used and on which model.
const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 27, 1, 44, 29);
const COMPUTERS: Record<string, string> = { "dev-mini0": "mini0", "dev-mini1": "mini1" };
const computerName = (deviceId: string | null) =>
  deviceId === null ? "ultra" : (COMPUTERS[deviceId] ?? deviceId);

const MBCURTIN = "acct_3f0738d7ceca";
const MBCURTIN_SECOND = "acct_aa11bb22cc33";
const OTHER_CLAUDE = "acct_0606bcafc834";
const GROK = "acct_5f390082";
const UNUSED = "acct_ffeeddccbbaa";

const known: KnownAccount[] = [
  {
    id: MBCURTIN,
    provider: "claude",
    name: "mbcurtin@gmail.com",
    login: { email: "mbcurtin@gmail.com" },
  },
  {
    id: MBCURTIN_SECOND,
    provider: "claude",
    name: "Claude account aa11bb22",
    login: { email: "MBCurtin@gmail.com" },
  },
  { id: OTHER_CLAUDE, provider: "claude", name: OTHER_CLAUDE },
  { id: GROK, provider: "grok", name: "Grok Personal" },
  { id: UNUSED, provider: "codex", name: "Spare Codex" },
];

function seededLedger() {
  const db = freshDatabase();
  const tasks = new TaskService({ db });
  const usage = new UsageStore(db);
  seedTask(tasks, {
    id: "rot-148",
    title: "Row tracker 148",
    status: "running",
    worktreeDir: "/w",
  });
  seedTask(tasks, {
    id: "rot-135",
    title: "Row tracker 135",
    status: "idle",
    worktreeDir: "/w2",
    deviceId: "dev-mini0",
  });
  const call = (
    taskId: string,
    accountId: string | undefined,
    provider: string,
    model: string,
    at: number,
  ) =>
    usage.record({
      taskId,
      ...(accountId ? { accountId } : {}),
      model: { provider, id: model },
      usage: { input: 10, output: 5 },
      at,
    });
  call("rot-148", MBCURTIN, "anthropic", "claude-sonnet-5-5", NOW - 2 * HOUR);
  call("rot-148", MBCURTIN, "anthropic", "claude-opus-5-5", NOW - 3 * 60_000);
  call("rot-135", MBCURTIN_SECOND, "anthropic", "claude-opus-5-5", NOW - 30 * HOUR);
  call("rot-135", OTHER_CLAUDE, "anthropic", "claude-haiku-5-5", NOW - 29 * HOUR);
  call("firstmate", OTHER_CLAUDE, "anthropic", "claude-opus-5-5", NOW - 4 * 60_000);
  call("rot-148", GROK, "xai", "grok-4.7", NOW - 5 * 24 * HOUR);
  // The app's reply checks name no account.
  usage.record({
    taskId: "firstmate",
    model: { provider: "typesafe", id: "jev-1.14.0" },
    usage: { input: 3, output: 1 },
    question: "reply-check",
    at: NOW - 90_000,
  });
  // Heard of only here, and called last month: left out of the list.
  call("rot-135", "acct_00000000", "xai", "grok-4.7", NOW - 40 * 24 * HOUR);
  return { db, tasks };
}

describe("readUsageNow", () => {
  it("answers each account's newest call with its model, task, computer and age", () => {
    const { db } = seededLedger();
    const now = readUsageNow({
      db,
      now: NOW,
      counts: { working: 1, idle: 1, queued: 0 },
      working: [],
      known,
      computerName,
    });
    const row = (id: string) => now.accounts.find((one) => one.account_ids.includes(id));
    expect(row(OTHER_CLAUDE)).toMatchObject({
      provider: "claude",
      account: OTHER_CLAUDE,
      model: "claude-opus-5-5",
      task: "first mate",
      computer: "ultra",
      age_min: 4,
    });
    expect(row(GROK)).toMatchObject({
      account: "Grok Personal",
      model: "grok-4.7",
      calls_24h: 0,
      age_min: 5 * 24 * 60,
    });
    expect(now.accounts.map((one) => one.account_ids[0])).not.toContain("acct_00000000");
  });

  it("merges one Claude login's account ids into one row under its email, newest call first", () => {
    const { db } = seededLedger();
    const now = readUsageNow({
      db,
      now: NOW,
      counts: { working: 0, idle: 0, queued: 0 },
      working: [],
      known,
      computerName,
    });
    const rows = now.accounts.filter((one) => one.account === "mbcurtin@gmail.com");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      account_ids: [MBCURTIN, MBCURTIN_SECOND].sort(),
      model: "claude-opus-5-5",
      calls_24h: 2,
      age_min: 3,
    });
    expect(now.accounts[0]?.account).toBe("typesafe, no account");
    expect(now.accounts[1]?.account).toBe("mbcurtin@gmail.com");
    expect(now.accounts[2]?.account).toBe(OTHER_CLAUDE);
  });

  it("lists a call with no account as one row for its provider", () => {
    const { db } = seededLedger();
    const now = readUsageNow({
      db,
      now: NOW,
      counts: { working: 0, idle: 0, queued: 0 },
      working: [],
      known,
      computerName,
    });
    expect(now.accounts.find((one) => one.account === "typesafe, no account")).toMatchObject({
      provider: "typesafe",
      account_ids: [],
      model: "jev-1.14.0",
      calls_24h: 1,
    });
  });

  it("lists a signed-in account that never called with no last call", () => {
    const { db } = seededLedger();
    const now = readUsageNow({
      db,
      now: NOW,
      counts: { working: 0, idle: 0, queued: 0 },
      working: [],
      known,
      computerName,
    });
    expect(now.accounts.at(-1)).toEqual({
      provider: "codex",
      account: "Spare Codex",
      account_ids: [UNUSED],
      last_call: null,
      age_min: null,
      model: null,
      task: null,
      computer: null,
      calls_24h: 0,
      working_now: 0,
    });
  });

  it("names the task's computer from where it runs and counts crewmates working on each account", () => {
    const { db, tasks } = seededLedger();
    const working = [tasks.get("rot-148"), tasks.get("rot-135")].flatMap((record) =>
      record
        ? [
            {
              key: record.key,
              title: record.title,
              deviceId: record.deviceId ?? null,
              accountId: record.id === "rot-148" ? MBCURTIN : OTHER_CLAUDE,
              model: "claude-opus-5-5",
              startedAt: NOW - HOUR,
            },
          ]
        : [],
    );
    const now = readUsageNow({
      db,
      now: NOW,
      counts: { working: 2, idle: 0, queued: 3 },
      working,
      known,
      computerName,
    });
    expect(now.crew).toMatchObject({ working: 2, idle: 0, queued: 3 });
    expect(now.crew.working_now.map((one) => [one.title, one.computer, one.account])).toEqual([
      ["Row tracker 148", "ultra", "mbcurtin@gmail.com"],
      ["Row tracker 135", "mini0", OTHER_CLAUDE],
    ]);
    const login = now.accounts.find((one) => one.account === "mbcurtin@gmail.com");
    expect(login).toMatchObject({ working_now: 1, computer: "ultra" });
    expect(now.accounts.find((one) => one.account === OTHER_CLAUDE)?.working_now).toBe(1);
  });

  it("gives the first mate's own newest call", () => {
    const { db } = seededLedger();
    const now = readUsageNow({
      db,
      now: NOW,
      counts: { working: 0, idle: 0, queued: 0 },
      working: [],
      known,
      computerName,
    });
    // The app's own reply check at 90 s carries a question, so it is not the first mate's call.
    expect(now.first_mate).toMatchObject({
      model: "claude-opus-5-5",
      age_min: 4,
      computer: "ultra",
      account: OTHER_CLAUDE,
      running: false,
    });
  });

  it("gives percent used per window of the newest allowance reading, from the percent remaining", () => {
    const { db } = seededLedger();
    const now = readUsageNow({
      db,
      now: NOW,
      counts: { working: 0, idle: 0, queued: 0 },
      working: [],
      known,
      allowance: [
        {
          accountId: MBCURTIN,
          measuredAt: NOW - 600_000,
          windows: [
            { label: "Session", percentRemaining: 76 },
            { label: "Weekly", percentRemaining: 87 },
          ],
        },
        {
          accountId: MBCURTIN,
          measuredAt: NOW - 9_000_000,
          windows: [{ label: "Session", percentRemaining: 10 }],
        },
      ],
      computerName,
    });
    const row = now.accounts.find((one) => one.account === "mbcurtin@gmail.com");
    expect(row?.percent_used).toEqual({ Session: 24, Weekly: 13 });
    expect(row?.percent_measured_at).toMatch(/^2026-12-2\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
  });

  it("keeps one email in two organizations as two rows, since each organization has its own allowance", () => {
    const { db } = seededLedger();
    const now = readUsageNow({
      db,
      now: NOW,
      counts: { working: 0, idle: 0, queued: 0 },
      working: [],
      known: [
        { ...known[0], login: { email: "mbcurtin@gmail.com", organization: "Acme" } },
        { ...known[1], login: { email: "mbcurtin@gmail.com", organization: "Personal" } },
      ] as KnownAccount[],
      computerName,
    });
    expect(now.accounts.filter((one) => one.account_ids.includes(MBCURTIN))).toHaveLength(1);
    expect(now.accounts.filter((one) => one.account_ids.includes(MBCURTIN_SECOND))).toHaveLength(1);
    expect(now.accounts.find((one) => one.account_ids.includes(MBCURTIN))?.account_ids).toEqual([
      MBCURTIN,
    ]);
  });

  it("names the provider by its allowance id and says whether the first mate's turn runs", () => {
    const { db } = seededLedger();
    const now = readUsageNow({
      db,
      now: NOW,
      counts: { working: 0, idle: 0, queued: 0 },
      working: [],
      known: [{ id: OTHER_CLAUDE, provider: "anthropic-claude", name: OTHER_CLAUDE }],
      firstMateRunning: true,
      computerName,
    });
    expect(now.accounts.find((one) => one.account_ids.includes(OTHER_CLAUDE))?.provider).toBe(
      "claude",
    );
    expect(now.first_mate.running).toBe(true);
  });

  it("keeps two organizations of one email apart even when the first row names none", () => {
    const { db } = seededLedger();
    const now = readUsageNow({
      db,
      now: NOW,
      counts: { working: 0, idle: 0, queued: 0 },
      working: [],
      known: [
        {
          id: MBCURTIN,
          provider: "claude",
          name: "mbcurtin@gmail.com",
          login: { email: "mbcurtin@gmail.com" },
        },
        {
          id: MBCURTIN_SECOND,
          provider: "claude",
          name: "mbcurtin@gmail.com",
          login: { email: "mbcurtin@gmail.com", organization: "Acme" },
        },
        {
          id: OTHER_CLAUDE,
          provider: "claude",
          name: "mbcurtin@gmail.com",
          login: { email: "mbcurtin@gmail.com", organization: "Personal" },
        },
      ],
      computerName,
    });
    const rows = now.accounts.filter((one) => one.account === "mbcurtin@gmail.com");
    expect(rows.map((one) => one.account_ids.sort())).toEqual(
      expect.arrayContaining([[MBCURTIN, MBCURTIN_SECOND].sort(), [OTHER_CLAUDE]]),
    );
    expect(rows).toHaveLength(2);
  });
});
