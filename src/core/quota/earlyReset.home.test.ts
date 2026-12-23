import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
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
import type { ComputerPort } from "../computers/computers";
import { type HomeComputerOptions, homeComputer } from "../computers/homeComputer";
import { absentKeychain } from "../host";
import { servedStartersFile } from "../models/servedStarters";
import { PI_CONTROL_PROFILE } from "../pi/controlProfile";
import { openInMemoryDatabase } from "../storage/db";
import { earlyResets } from "./earlyReset";
import { startHomeQuota } from "./homeQuota";

/**
 * Intent: the captain's ask of December 2026, "when a quota reading shows a
 * limit has reset earlier than it said, restart the work that limit stopped",
 * on the first mate's own computer. Real: its account store, its reading of
 * the Claude sign-in, its adopted token file, its allowance service, its side
 * of the computer port and its crew supervisor. The client named no email for
 * the token, only the ids of its login. Stand-ins: the clock, the crewmate's
 * session, Claude's client and its usage answer, since nobody can make a
 * provider reset a limit early.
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

/** A crewmate on the home whose turns the token account serves, idle after its first. */
async function crewmateOn(at: Awaited<ReturnType<typeof home>>) {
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
