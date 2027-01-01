import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { standingCutOff } from "@shared/accounts";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { QuotaProviderView } from "@shared/quota";
import type { ComputerSignIns } from "@shared/signIns";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  type FakeCrewmate,
  fakeCrewmate,
  intentOf,
  setup,
} from "../../../tests/helpers/crewHarness";
import { settle, wakesThroughInbox } from "../../../tests/helpers/idleLadderHarness";
import { ACCOUNT_A, policyAnswerFile } from "../../../tests/helpers/policyAnswer";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { createOwnAccounts } from "../accounts/ownAccounts";
import { ClaudeAuthBackend } from "../claude/claudeAuth";
import { POLICY_ANSWER_FILE } from "../claude/tokenLogin";
import type { AccountChange, ComputerPort } from "../computers/computers";
import { signInsNowOf } from "../computers/deviceComputer";
import { type HomeComputerOptions, homeComputer } from "../computers/homeComputer";
import { CONTRACT_CHANGES } from "../connection/contractChanges";
import { startComputerAccounts } from "../helper/accounts";
import { SignInHost } from "../helper/signIns";
import { absentKeychain } from "../host";
import { servedStartersFile } from "../models/servedStarters";
import type { AccountServeability } from "../orchestrator/idleLadder";
import type { AccountVault } from "../pi/accountVault";
import { PI_CONTROL_PROFILE } from "../pi/controlProfile";
import { catalogRefreshesSettled } from "../pi/modelRuntime";
import { SetupTokenAccounts } from "../pi/setupTokenAccounts";
import { openInMemoryDatabase } from "../storage/db";
import { earlyResets } from "./earlyReset";
import { startHomeQuota } from "./homeQuota";
import { parseClaudeUsage } from "./providers/claude";

/**
 * Intent: the captain's ask of December 2026, "when a quota reading shows a
 * limit has reset earlier than it said, restart the work that limit stopped",
 * on the first mate's own computer. Real: its account store, its reading of
 * the Claude sign-in, its adopted token file, its allowance service, its side
 * of the computer port and its crew supervisor. The client named no email for
 * the token, only the ids of its login. Stand-ins: the clock, the crewmate's
 * session, Claude's client and its usage answer, since nobody can make a
 * provider reset a limit early.
 *
 * The last case is a computer that runs work, restarted while its account is
 * held. Real there: its account store, closed and started again over its
 * folder, its adopted token file, and the report and orders it answers. The
 * connection is a direct call.
 */

const MINUTE = 60_000;
const STOPPED = Date.parse("2026-12-23T03:01:53Z");
const NAMED_RESET = Date.parse("2026-12-29T00:00:00Z");

/** Percent used per window in Claude's next usage answer. */
const usage = { session: 0, week: 0 };
let server: Server;
let claudeUsageUrl: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: STOPPED });
  const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
  server = createServer((_request, response) => {
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({
        five_hour: { utilization: usage.session, resets_at: at(4) },
        seven_day: { utilization: usage.week, resets_at: at(160) },
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  claudeUsageUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/usage`;
});
afterEach(async () => {
  vi.useRealTimers();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

/** What Claude's client writes in an account's folder when the captain signs in there. */
function writeSignIn(configDir: string) {
  const written = (name: string, value: object) =>
    writeFileSync(join(configDir, name), JSON.stringify(value), { mode: 0o600 });
  written(".credentials.json", {
    claudeAiOauth: { accessToken: "access", expiresAt: NAMED_RESET, subscriptionType: "max" },
  });
  written(".claude.json", {
    oauthAccount: {
      emailAddress: "builder@example.com",
      accountUuid: ACCOUNT_A.account,
      organizationUuid: ACCOUNT_A.organization,
    },
  });
}

/** A home with a setup-token account and its own sign-in for the same login. */
async function home() {
  const dir = scratchDir("infinitary-early-reset-home-");
  const tokens = join(dir, "claude-tokens");
  const terminal = join(dir, ".claude");
  mkdirSync(tokens, { mode: 0o700 });
  mkdirSync(terminal, { mode: 0o700 });
  const file = join(tokens, "work.token");
  writeFileSync(file, "sk-ant-oat01-early-reset-test\n", { mode: 0o600 });
  // Written before the stop, as the client's answer about it, never at this run's real time.
  utimesSync(file, new Date(STOPPED - 60 * MINUTE), new Date(STOPPED - 60 * MINUTE));
  const claude = new ClaudeAuthBackend({
    run: async (args, configDir) => {
      if (args.includes("login")) writeSignIn(configDir);
      return { code: 0, stdout: JSON.stringify({ loggedIn: true }), stderr: "" };
    },
    available: () => true,
    keychain: absentKeychain,
    configDir: () => terminal,
  });
  const own = createOwnAccounts({
    paths: { accountsDir: join(dir, "accounts") },
    tokenLogins: {
      probe: async ({ configDir }) => {
        writeFileSync(join(configDir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_A, Date.now()));
        return {};
      },
      pauseNew: false,
    },
    servedStarters: {
      store: () => servedStartersFile(join(dir, "served-starters.json")),
      url: undefined,
      starters: false,
    },
    store: {
      backends: [claude],
      packaged: false,
      claudeConfigDir: () => terminal,
      claudeList: { read: async () => [], clientVersion: async () => "2.1.0" },
      rail: { protectedIds: () => [] },
    },
    claude: { access: async () => undefined, keychain: absentKeychain, mayAsk: true },
  });
  await own.vault.setupTokens.adopt(tokens, terminal);
  const token = own.vault.list(CLAUDE_PROVIDER_ID)[0];
  if (!token) throw new Error("The token file was not adopted.");
  await own.vault.add(CLAUDE_PROVIDER_ID, "oauth", {
    prompt: async () => "",
    notify: () => {},
    openExternal: async () => {},
  });
  await own.vault.views();
  const quota = startHomeQuota({
    standIns: { quotaEndpoints: { claudeUsageUrl } },
    db: openInMemoryDatabase(),
    own,
    auth: { catalogModels: () => [] } as never,
    broadcast: () => {},
  });
  const computer = homeComputer({
    vault: own.vault,
    homeQuota: quota,
    now: Date.now,
  } as unknown as HomeComputerOptions);
  const early = earlyResets({
    computers: { ids: () => [], at: () => computer as ReturnType<ComputerPort["at"]> },
    on: () => true,
    now: Date.now,
  });
  /** A crewmate's turn on the token account, refused for the week. */
  const refuse = () => {
    quota.recordClaudeRateLimit(token.id, {
      status: "rejected",
      windowId: "seven_day",
      utilization: 1,
      resetsAt: NAMED_RESET,
    });
    quota.noteCutOff(token.id, { class: "no_headroom", resetsAt: NAMED_RESET });
  };
  return {
    computer,
    vault: own.vault,
    token: token.id,
    refuse,
    noteCutOff: quota.noteCutOff,
    /** The usage answer read `minutes` after the refusal, and what the app does with it. */
    readAt: async (minutes: number, used: { session: number; week: number }) => {
      vi.setSystemTime(STOPPED + minutes * MINUTE);
      Object.assign(usage, used);
      await quota.quota.refresh("interval");
      await early.read();
      await quota.quota.refresh("pushed");
    },
    row: () => quota.quota.latest()?.providers.find((row) => row.accountId === token.id),
  };
}

it("ends the token account's hold once the same login reads room, and its row stops saying 0%", async () => {
  const at = await home();
  at.refuse();
  await at.readAt(1, { session: 60, week: 100 });
  expect(at.vault.cutOff(at.token)).toMatchObject({ class: "no_headroom", resetsAt: NAMED_RESET });
  expect(at.row()?.windows).toMatchObject([{ id: "seven_day", percentRemaining: 0 }]);

  await at.readAt(60, { session: 0, week: 2 });
  expect(at.vault.cutOff(at.token)).toBeUndefined();
  // Unknown, not zero, and not the other account's 98% either.
  expect(at.row()?.windows ?? []).toEqual([]);
  // Nothing the refused turn left brings the hold back at a later reading.
  await at.readAt(75, { session: 1, week: 3 });
  expect(at.vault.cutOff(at.token)).toBeUndefined();
  expect(at.row()?.windows ?? []).toEqual([]);
});

it("says the ids of the login behind its own sign-in and behind the token file", async () => {
  const at = await home();
  expect(at.computer.signIns.now()?.accounts.map((account) => account.loginIds)).toEqual([
    ACCOUNT_A,
    ACCOUNT_A,
  ]);
});

it("leaves a hold that began after the one the reading answered", async () => {
  const at = await home();
  at.refuse();
  const first = at.vault.cutOff(at.token);
  // The captain's Try again ends the first hold; the turn it starts is refused too.
  at.vault.tryPastSpent(at.token);
  vi.setSystemTime(STOPPED + 30 * MINUTE);
  at.refuse();
  await at.computer.signIns.set({
    kind: "limit-reset",
    accountId: at.token,
    since: first?.since ?? 0,
  });
  expect(at.vault.cutOff(at.token)?.since).toBe(STOPPED + 30 * MINUTE);
});

/** What the crew reads of the holds on accounts, from a computer's own store or its report. */
type HeldAccounts = Pick<AccountServeability, "cutOff"> & Pick<AccountVault, "onCutOffChange">;

/** A crewmate whose turns the token account serves, idle after its first. */
async function crewmateOn(at: {
  token: string;
  vault: HeldAccounts;
  noteCutOff: AccountVault["noteCutOff"];
}) {
  const crewmate: FakeCrewmate = {
    ...fakeCrewmate(),
    controlProfile: { ...PI_CONTROL_PROFILE, backgroundWork: "client", failureSignals: "typed" },
  };
  const { supervisor } = wakesThroughInbox(
    setup(crewmate, {
      now: Date.now,
      accounts: {
        selectForSpawn: () => at.token,
        reselectForResume: () => ({ accountId: at.token, changed: false }),
        labelOf: () => "Work",
      },
      routedModel: { provider: CLAUDE_PROVIDER_ID, id: "claude-opus" },
      serveability: {
        cutOff: (accountId) => at.vault.cutOff(accountId),
        providerName: () => "Claude",
      },
      noteCutOff: at.noteCutOff,
    }),
  );
  // As `homeAccountCards` hears it: a hold recorded or cleared reaches the crew's lanes at once.
  at.vault.onCutOffChange(() => supervisor.reconcileCutOffs());
  const { taskId } = await supervisor.intake.commission({
    title: "Website footer",
    intent: intentOf("Fix the footer."),
  });
  await expect.poll(() => crewmate.promptCalls.length).toBe(1);
  crewmate.emit({ type: "turn_end", taskId });
  crewmate.finishPrompt();
  await settle();
  return {
    crewmate,
    taskId,
    steer: (words: string) => supervisor.steer.steerCrewmate(taskId, words, "captain"),
  };
}

it("a crewmate the limit stopped there goes on by itself, in one turn, with what it was told meanwhile", async () => {
  const at = await home();
  const { crewmate, taskId, steer } = await crewmateOn(at);
  await steer("Make the footer blue.");
  await expect.poll(() => crewmate.promptCalls.length).toBe(2);
  at.refuse();
  crewmate.emit({
    type: "turn_failed",
    taskId,
    error: "You've hit your weekly limit",
    cutOff: { class: "no_headroom", resetsAt: NAMED_RESET },
  });
  crewmate.emit({ type: "turn_end", taskId });
  crewmate.finishPrompt();
  await settle();
  expect(await steer("Make the header blue.")).toBe("recorded-held");
  await at.readAt(1, { session: 60, week: 100 });
  await settle();
  expect(crewmate.promptCalls).toHaveLength(2);

  await at.readAt(60, { session: 0, week: 2 });
  await expect.poll(() => crewmate.promptCalls.length).toBe(3);
  expect(crewmate.promptCalls[2]).toContain("Make the header blue.");
  await at.readAt(75, { session: 1, week: 3 });
  await settle();
  expect(crewmate.promptCalls).toHaveLength(3);
});

/** A computer that runs work with a setup-token account, and what the home last heard it say. */
async function workComputer() {
  const root = scratchDir("infinitary-early-reset-work-");
  const tokens = join(root, "claude-tokens");
  const terminal = join(root, ".claude");
  mkdirSync(tokens, { mode: 0o700 });
  mkdirSync(terminal, { mode: 0o700 });
  const file = join(tokens, "work.token");
  writeFileSync(file, "sk-ant-oat01-early-reset-test\n", { mode: 0o600 });
  utimesSync(file, new Date(STOPPED - 60 * MINUTE), new Date(STOPPED - 60 * MINUTE));
  // Each start adopts the token folder again behind itself, and nothing else says when that ends.
  const adoptions = vi.spyOn(SetupTokenAccounts.prototype, "adopt");
  let loginReads = 0;
  let said: ComputerSignIns | undefined;
  let heard = () => {};
  const start = async () => {
    const accounts = await startComputerAccounts({
      dataDir: join(root, "data"),
      clock: false,
      onAllowance: () => {},
      tokenDir: tokens,
      claude: {
        available: () => true,
        configDir: () => terminal,
        run: async () => ({ code: 0, stdout: "{}", stderr: "" }),
      },
      claudeList: { read: async () => [], clientVersion: async () => "2.1.0" },
      tokenLoginProbe: async ({ configDir }) => {
        loginReads += 1;
        writeFileSync(join(configDir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_A, Date.now()));
        return {};
      },
    });
    const host = new SignInHost({
      accounts,
      forges: { view: () => ({ signIns: [], hosts: [] }) } as never,
      tell: async (_channel, args) => {
        [said] = args as [ComputerSignIns];
        heard();
      },
      log: () => {},
      homeChanges: () => CONTRACT_CHANGES.names,
    });
    return { accounts, host };
  };
  let run = await start();
  // The start does not wait for a new file's read, so its account follows it.
  const token = await vi.waitFor(() => {
    const [row] = run.accounts.vault.list(CLAUDE_PROVIDER_ID);
    if (!row) throw new Error("The token file was not adopted.");
    return row.id;
  });
  // A new file's account starts paused until the captain resumes it.
  run.accounts.vault.setEnabled(token, true);
  await run.accounts.readAllowance("demand");
  await run.host.report();
  const account = () => said?.accounts.find((row) => row.id === token);
  return {
    token,
    account,
    row: () => said?.quota?.providers.find((row) => row.accountId === token),
    loginReads: () => loginReads,
    vault: {
      cutOff: () => {
        const row = account();
        return row && standingCutOff(row, Date.now());
      },
      onCutOffChange: (listener) => {
        heard = () => listener(token);
        return () => {};
      },
    } satisfies HeldAccounts,
    /** A turn there refused for the week: its session's words, then its typed cut-off. */
    refuse: async () => {
      run.accounts.recordTokenReading(token, {
        status: "rejected",
        windowId: "seven_day",
        utilization: 1,
        resetsAt: NAMED_RESET,
      });
      run.accounts.noteCutOff(token, { class: "no_headroom", resetsAt: NAMED_RESET });
      await run.host.report();
    },
    restart: async () => {
      await run.host.close();
      run.accounts.close();
      run = await start();
      await run.accounts.readAllowance("demand");
      await run.host.report();
    },
    port: {
      id: "mini",
      reach: () => "in-reach",
      supports: () => true,
      signIns: {
        now: () => (said ? signInsNowOf(said, Date.now()) : null),
        set: async (change: AccountChange) => {
          if (change.kind !== "limit-reset") throw new Error(`Not sent there: ${change.kind}`);
          const { accountId, since } = change;
          await run.host.answer("inf:sign-ins:limit-reset", [{ accountId, since }]);
        },
      },
    } as unknown as ReturnType<ComputerPort["at"]>,
    close: async () => {
      await run.host.close();
      run.accounts.close();
      // A late adoption or catalog write would put the scratch folder back after its removal.
      await Promise.allSettled(adoptions.mock.results.map((adoption) => adoption.value));
      adoptions.mockRestore();
      await catalogRefreshesSettled();
    },
  };
}

/** Another account of the login on the home, as Claude's usage answer listed it on December 23, 2026: no session. */
function readAtHome(minutes: number, usedOfWeek: number): ReturnType<ComputerPort["at"]> {
  const measuredAt = STOPPED + minutes * MINUTE;
  const resets_at = new Date(NAMED_RESET).toISOString();
  const { windows } = parseClaudeUsage(
    {
      limits: [
        { kind: "weekly_all", group: "weekly", percent: usedOfWeek, resets_at },
        {
          kind: "weekly_scoped",
          group: "weekly",
          percent: 0,
          resets_at,
          scope: { model: { id: null, display_name: "Fable" } },
        },
      ],
    },
    measuredAt,
  );
  const row: QuotaProviderView = {
    provider: "claude",
    label: "Claude",
    accountId: "mine",
    accountLabel: "Claude",
    status: "ok",
    stale: false,
    measuredAt,
    windows,
  };
  return {
    id: null,
    reach: () => "here",
    supports: () => true,
    signIns: {
      now: () => ({
        accounts: [{ id: "mine", providerId: CLAUDE_PROVIDER_ID, loginIds: ACCOUNT_A }],
        allowance: {
          generatedAt: new Date(measuredAt).toISOString(),
          fetchedAt: measuredAt,
          providers: [row],
        },
      }),
    },
  } as unknown as ReturnType<ComputerPort["at"]>;
}

it("a crewmate stopped on a work computer goes on after that computer restarted, from a reading with no session", async () => {
  const there = await workComputer();
  try {
    let here = readAtHome(0, 100);
    const early = earlyResets({
      computers: { ids: () => ["mini"], at: (id) => (id === null ? here : there.port) },
      on: () => true,
      now: Date.now,
    });
    // That computer records its own turn's cut-off, so the home records nothing.
    const { crewmate, taskId, steer } = await crewmateOn({ ...there, noteCutOff: () => {} });
    await steer("Make the footer blue.");
    await expect.poll(() => crewmate.promptCalls.length).toBe(2);
    await there.refuse();
    crewmate.emit({
      type: "turn_failed",
      taskId,
      error: "You've hit your weekly limit",
      cutOff: { class: "no_headroom", resetsAt: NAMED_RESET },
    });
    crewmate.emit({ type: "turn_end", taskId });
    crewmate.finishPrompt();
    await settle();
    expect(await steer("Make the header blue.")).toBe("recorded-held");
    expect(there.row()?.windows).toMatchObject([{ id: "seven_day", percentRemaining: 0 }]);

    const held = there.account()?.cutOff;
    expect(held).toMatchObject({ class: "no_headroom", resetsAt: NAMED_RESET });

    vi.setSystemTime(STOPPED + 30 * MINUTE);
    await there.restart();
    expect(there.account()).toMatchObject({ cutOff: held, loginIds: ACCOUNT_A });
    expect(there.row()?.windows).toEqual([]);

    vi.setSystemTime(STOPPED + 60 * MINUTE);
    here = readAtHome(60, 100);
    await early.read();
    await settle();
    expect(there.account()?.cutOff).toBeDefined();
    expect(crewmate.promptCalls).toHaveLength(2);

    vi.setSystemTime(STOPPED + 75 * MINUTE);
    here = readAtHome(75, 25);
    await early.read();
    await expect.poll(() => crewmate.promptCalls.length).toBe(3);
    expect(crewmate.promptCalls[2]).toContain("Make the header blue.");
    expect(there.account()?.cutOff).toBeUndefined();
    await early.read();
    await settle();
    expect(crewmate.promptCalls).toHaveLength(3);
    // Counted last: the restarted computer reads its token files behind its start.
    expect(there.loginReads()).toBe(1);
  } finally {
    await there.close();
  }
});
