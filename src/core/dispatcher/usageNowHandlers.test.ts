import { describe, expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import type { AccountNow } from "../computers/computers";
import { UsageStore } from "../storage/usageStore";
import { usageNowHandlers } from "./usageNowHandlers";

// FORK-1812 review: the live handler, with the provider ids and account keys the app really uses
// ("anthropic-claude", a computer's key for its account), not the ones a reader test hands in.
const MBCURTIN = "acct_3f0738d7ceca";
const MBCURTIN_MINI0 = "acct_aa11bb22cc33";

const claude = (id: string, identity: string): AccountNow => ({
  id,
  providerId: "anthropic-claude",
  label: identity,
  enabled: true,
  onTerminalLogin: false,
  onAccess: false,
  spent: false,
  identity,
});

function handler() {
  const db = freshDatabase();
  const usage = new UsageStore(db);
  const at = Date.now() - 5 * 60_000;
  for (const [accountId, taskId] of [
    [MBCURTIN, "rot-148"],
    [MBCURTIN_MINI0, "rot-135"],
  ] as const)
    usage.record({
      taskId,
      accountId,
      model: { provider: "anthropic-claude", id: "claude-opus-5-5" },
      usage: { input: 10, output: 5 },
      at,
    });
  const signIns: Record<string, { accounts: AccountNow[]; allowance: unknown }> = {
    home: {
      accounts: [claude(MBCURTIN, "mbcurtin@gmail.com")],
      // The newest reading of the home's allowance: 76% of the session and 87% of the week remain.
      allowance: {
        generatedAt: "",
        fetchedAt: Date.now() - 600_000,
        providers: [
          {
            provider: "claude",
            label: "Claude",
            accountId: MBCURTIN,
            status: "ok",
            stale: false,
            measuredAt: Date.now() - 600_000,
            windows: [
              { id: "five_hour", label: "Session", percentRemaining: 76 },
              { id: "seven_day", label: "Weekly", percentRemaining: 87 },
            ],
          },
        ],
      },
    },
    "dev-mini0": { accounts: [claude(MBCURTIN_MINI0, "MBCurtin@gmail.com")], allowance: null },
  };
  const working = [
    {
      key: "ROT-135",
      title: "Row tracker 135",
      deviceId: "dev-mini0",
      // The record's account is null after a switch there; the app's bound account is the key on that computer.
      accountId: null,
      model: "anthropic-claude/claude-opus-5-5",
      startedAt: Date.now() - 60_000,
      id: "rot-135",
    },
  ];
  return usageNowHandlers({
    recordDatabase: db,
    supervisor: {
      facts: {
        workingTasks: () => working,
        crewCounts: () => ({ working: 1, idle: 0, queued: 0 }),
      },
      boundAccount: () => `${MBCURTIN_MINI0}@dev-mini0`,
    },
    // A computer with Can take work off still has sign-ins to read.
    computers: {
      list: () => [
        { id: "dev-mini0", name: "mini0", kind: "mac", abilities: { work: { on: false } } },
      ],
    },
    computerPort: {
      at: (id: string | null) => ({ signIns: { now: () => signIns[id ?? "home"] ?? null } }),
    },
    connector: { store: { usageOn: () => true } },
    devices: { names: { own: () => "ultra" } },
    ownComputerName: "ultra",
    firstmate: { isBusy: () => true },
  } as never)["inf:usage:now"]();
}

describe("inf:usage:now as the app answers it", () => {
  it("merges one Claude login held on two computers into one row, named by its email, provider claude", async () => {
    const read = await handler();
    const rows = read.accounts.filter((one) => one.account === "mbcurtin@gmail.com");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      provider: "claude",
      account_ids: [MBCURTIN, MBCURTIN_MINI0].sort(),
      calls_24h: 2,
      working_now: 1,
    });
  });

  it("gives percent used from the newest allowance reading of any of the login's accounts", async () => {
    const read = await handler();
    expect(read.accounts.find((one) => one.account === "mbcurtin@gmail.com")?.percent_used).toEqual(
      { Session: 24, Weekly: 13 },
    );
  });

  it("gives a crewmate on another computer its bound account, the bare model and its computer", async () => {
    const read = await handler();
    expect(read.crew.working_now).toEqual([
      expect.objectContaining({
        task: "ROT-135",
        computer: "mini0",
        account: "mbcurtin@gmail.com",
        account_id: MBCURTIN_MINI0,
        model: "claude-opus-5-5",
      }),
    ]);
    expect(read.first_mate.running).toBe(true);
  });
});
