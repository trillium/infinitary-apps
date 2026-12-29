import type { AccountView } from "@shared/accounts";
import type { ComputerSignIns } from "@shared/signIns";
import { describe, expect, it } from "vitest";
import { accountKeyOn } from "../placed/accountKeys";
import type { AccountDecisionInput } from "../storage/decisionStore";
import { AccountSelectors, SelectionMarks, selectorsAttachment } from "./accountChoice";
import { ASKED_ACCOUNT_REASON, accountAskReader, startsOnAsked } from "./fork_accountAsk";

/**
 * The captain's ask (fable-cw5.53): "launch X task on Y account on Z
 * machine". The task's own account is kept on its record and read by every
 * pick: the task runs on that account of that computer, a paused account or
 * an unknown computer is refused with what passes, and nothing - a
 * preference, more room elsewhere, a run-out move or a resume - puts the
 * task on another account.
 */

const NOW = Date.parse("2026-12-29T12:00:00Z");
const DEVICE = "ultra";
const PROVIDER = "anthropic-claude";
const FABLE = "claude-fable-5-2";

function claude(id: string, extra: Partial<AccountView> = {}): AccountView {
  return {
    id,
    providerId: PROVIDER,
    kind: "subscription_oauth",
    label: `Account ${id}`,
    identity: `${id}@example.com`,
    enabled: true,
    connected: true,
    pinned: false,
    createdAt: 1,
    claudeLogin: "own-folder",
    ...extra,
  };
}

function reading(accountId: string, percentRemaining: number) {
  return {
    provider: "claude",
    label: "Claude",
    accountId,
    status: "ok" as const,
    stale: false,
    windows: [
      {
        id: "five_hour",
        label: "5h",
        percentRemaining,
        resetsAtMs: NOW + 3_600_000,
        windowSeconds: 5 * 3600,
      },
    ],
  };
}

function there(accounts: AccountView[], room: Record<string, number>): ComputerSignIns {
  return {
    providers: [],
    accounts,
    quota: {
      generatedAt: new Date(NOW).toISOString(),
      fetchedAt: NOW,
      providers: Object.entries(room).map(([id, percent]) => reading(id, percent)),
    },
    served: accounts.map((account) => ({
      accountId: account.id,
      models: [{ provider: PROVIDER, id: FABLE }],
    })),
  };
}

/** The selectors of every computer, `ultra` saying `signIns`, each task asked onto what `asks` names. */
function fleet(signIns: ComputerSignIns | null, asks: Record<string, string> = {}) {
  const recorded: AccountDecisionInput[] = [];
  const records = new Map(
    Object.entries(asks).map(([id, ask]) => [id, { shape: { account_ask: ask } }]),
  );
  const selectors = new AccountSelectors({
    home: () => null,
    said: (deviceId) => (deviceId === DEVICE ? signIns : null),
    projectOf: () => null,
    accountAsk: accountAskReader(records),
    decisions: {
      recordAccount: (input: AccountDecisionInput) => recorded.push(input),
      latestRouting: () => ({ provider: PROVIDER, model: FABLE }) as never,
    },
    marks: new SelectionMarks(() => NOW),
    now: () => NOW,
  });
  return { selectors, accounts: selectorsAttachment(selectors), recorded };
}

const ONE = accountKeyOn(DEVICE, "one");
const input = (name: string, extra: { model?: string; deviceId?: string | null } = {}) => ({
  name,
  handle: 'FORK-9 "Build it"',
  taskId: "pinned",
  deviceId: DEVICE as string | null,
  computer: "ultra",
  ...extra,
});

describe("launching a task on a named account of a named computer", () => {
  // Account two has more room and holds Prefer for crew work: any other task takes it.
  const signIns = there([claude("one"), claude("two", { pinned: true })], { one: 20, two: 90 });

  it("runs there and records the account and the computer, whatever is preferred or has more room", async () => {
    const { accounts, recorded } = fleet(signIns, { pinned: ONE });
    expect(await accounts.selectForSpawn("free", PROVIDER, { model: FABLE }, DEVICE)).toBe("two");
    expect(await accounts.selectForSpawn("pinned", PROVIDER, { model: FABLE }, DEVICE)).toBe("one");
    const row = recorded.at(-1);
    expect(row?.taskId).toBe("pinned");
    expect(row?.accountId).toBe(ONE);
    expect(row?.reasons).toContain(ASKED_ACCOUNT_REASON);
    expect(row?.facts).toMatchObject({ kind: "account-candidates", computer: DEVICE });
  });

  it("names the account by its login email, its name or its id, and answers its key", () => {
    const { accounts } = fleet(signIns);
    for (const name of ["one@example.com", "ONE@Example.com", "Account one", "one"])
      expect(accounts.resolveAsk?.(input(name))).toMatchObject({ ok: true, key: ONE });
  });

  it("offers the task only its account's models where it runs", () => {
    const at = fleet(signIns, { pinned: ONE }).selectors.at(DEVICE);
    expect(at.offers("one", "pinned")).toBe(true);
    expect(at.offers("two", "pinned")).toBe(false);
    expect(at.offers("two", "free")).toBe(true);
  });
});

describe("a named account that cannot run the task", () => {
  it("refuses a paused account with what passes, and uses no other account", async () => {
    const paused = there([claude("one", { enabled: false }), claude("two")], { one: 80, two: 90 });
    const { accounts, selectors, recorded } = fleet(paused, { pinned: ONE });
    const answer = accounts.resolveAsk?.(input("one@example.com"));
    expect(answer?.ok).toBe(false);
    const refused = answer && !answer.ok ? answer.refused : "";
    expect(refused).toContain('FORK-9 "Build it" was not put on that account');
    expect(refused).toContain("Account one <one@example.com> [id one] on ultra is paused.");
    expect(refused).toContain("no other account or computer was chosen");
    expect(refused).toContain("It passes once that account is resumed");
    expect(refused).toContain("Account two <two@example.com> [id two]");
    // A task already asked onto it starts on no other account, and is offered none.
    expect(await accounts.selectForSpawn("pinned", PROVIDER, { model: FABLE }, DEVICE)).toBe(
      undefined,
    );
    expect(recorded.every((row) => row.accountId !== accountKeyOn(DEVICE, "two"))).toBe(true);
    expect(selectors.at(DEVICE).offers("two", "pinned")).toBe(false);
  });

  it("refuses a signed-out account, one that is unknown, and a name two accounts share", () => {
    const signIns = there(
      [
        claude("one", { needsReauth: true }),
        claude("two", { label: "Max" }),
        claude("three", { label: "Max" }),
      ],
      { one: 80, two: 90, three: 90 },
    );
    const { accounts } = fleet(signIns);
    expect(accounts.resolveAsk?.(input("one"))).toMatchObject({
      ok: false,
      refused: expect.stringContaining("is signed out."),
    });
    expect(accounts.resolveAsk?.(input("nobody@example.com"))).toMatchObject({
      ok: false,
      refused: expect.stringContaining('no account on ultra is named "nobody@example.com"'),
    });
    expect(accounts.resolveAsk?.(input("max"))).toMatchObject({
      ok: false,
      refused: expect.stringContaining('"max" names 2 accounts on ultra'),
    });
  });

  it("refuses an account that does not serve the task's model", () => {
    const { accounts } = fleet(there([claude("one")], { one: 80 }));
    expect(accounts.resolveAsk?.(input("one", { model: "claude-opus-5-5" }))).toMatchObject({
      ok: false,
      refused: expect.stringContaining("does not serve claude-opus-5-5"),
    });
    expect(accounts.resolveAsk?.(input("one", { model: FABLE }))).toMatchObject({ ok: true });
  });
});

describe("a named computer that cannot run the task", () => {
  it("refuses a computer that is unknown or has said nothing, and uses no other computer", async () => {
    const signIns = there([claude("one")], { one: 80 });
    const { accounts } = fleet(signIns, { pinned: accountKeyOn("gone", "one") });
    const answer = accounts.resolveAsk?.(input("one", { deviceId: "gone" }));
    expect(answer).toMatchObject({
      ok: false,
      refused: expect.stringContaining("has not said which accounts it has"),
    });
    expect(answer && !answer.ok ? answer.refused : "").toContain(
      "no other account or computer was chosen",
    );
    // Asked onto an account of a computer that is gone, it takes no account of the one in reach.
    expect(await accounts.selectForSpawn("pinned", PROVIDER, { model: FABLE }, DEVICE)).toBe(
      undefined,
    );
    expect(await accounts.selectForSpawn("pinned", PROVIDER, { model: FABLE }, "gone")).toBe(
      undefined,
    );
  });
});

describe("moves that would take a task off its named account", () => {
  const signIns = there([claude("one"), claude("two")], { one: 0, two: 90 });

  it("a run-out move takes any other task to the account with room, never one asked onto its account", () => {
    const { accounts } = fleet(signIns, { pinned: ONE });
    expect(accounts.runOutTarget?.("free", PROVIDER, ONE, FABLE)).toBe(accountKeyOn(DEVICE, "two"));
    expect(accounts.runOutTarget?.("pinned", PROVIDER, ONE, FABLE)).toBe(undefined);
  });

  it("a resume keeps the asked account while it serves and binds no sibling once it does not", async () => {
    const { accounts } = fleet(signIns, { pinned: ONE });
    const model = { provider: PROVIDER, id: FABLE };
    expect(await accounts.reselectForResume("pinned", "one", model, DEVICE)).toMatchObject({
      accountId: "one",
      changed: false,
    });
    const paused = there([claude("one", { enabled: false }), claude("two")], { one: 50, two: 90 });
    const later = fleet(paused, { pinned: ONE }).accounts;
    expect((await later.reselectForResume("free", "one", model, DEVICE)).accountId).toBe("two");
    expect((await later.reselectForResume("pinned", "one", model, DEVICE)).accountId).toBe(
      undefined,
    );
  });
});

describe("a start of a task asked onto an account", () => {
  it("goes on only with that account on the computer the task starts on, never with none or another", () => {
    const record = { deviceId: DEVICE, shape: { account_ask: ONE } };
    expect(startsOnAsked(record, "one")).toBe(true);
    expect(startsOnAsked(record, "two")).toBe(false);
    expect(startsOnAsked(record, undefined)).toBe(false);
    // The same account id on the first mate's own computer is another account.
    expect(startsOnAsked({ deviceId: null, shape: { account_ask: ONE } }, "one")).toBe(false);
    expect(startsOnAsked({ deviceId: null, shape: { account_ask: "one" } }, "one")).toBe(true);
    expect(startsOnAsked({ deviceId: DEVICE, shape: {} }, undefined)).toBe(true);
  });
});
