import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { CLAUDE_MODELS } from "../../src/core/claude/claudeModels";
import { DESCRIPTOR_CLIENT_FLOOR } from "../../src/core/claude/setupTokens";
import { POLICY_ANSWER_FILE } from "../../src/core/claude/tokenLogin";
import { startComputerAccounts } from "../../src/core/helper/accounts";
import { startConversations } from "../../src/core/helper/conversations";
import { joinHome } from "../../src/core/helper/join";
import { startSignIns } from "../../src/core/helper/signIns";
import {
  captainTurn,
  PROVIDER_FAILED_RETRY_LINE,
  renderWake,
} from "../../src/core/orchestrator/wakes";
import { catalogRefreshesSettled } from "../../src/core/pi/modelRuntime";
import { buildWindow } from "../../src/core/quota/pace";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { CLAUDE_CLIENT_MISSING_TEXT } from "../../src/shared/claudeClient";
import * as m from "../../src/shared/i18n/messages.generated";
import { CLAUDE_PROVIDER_ID } from "../../src/shared/providers";
import { policyAnswerFile } from "../helpers/policyAnswer";
import { scratchDir } from "../helpers/scratchDirs";
import type { ScriptedCall } from "../helpers/scriptedCalls";
import {
  type SDKUserMessage,
  scriptedClaudeFactory,
  scriptedClaudeQuery,
} from "../helpers/scriptedClaudeQuery";
import { CLAUDE_CREW_ACCOUNT, launchClaudeCrew, signedInAs } from "./claudeCrew";
import { waitForFirstmateIdle } from "./crew";
import { showComputerAccounts } from "./deviceFixtures";
import { FIRST_CONTACT_TIMEOUT_MS } from "./helperContact";
import { type HelperRun, startHelper } from "./helperRun";
import { type LaunchedApp, launchApp } from "./launch";
import { readInMain } from "./mainProcess";
import { regionShot } from "./pictures";
import { promptInput } from "./prompt";
import { served } from "./providerRequest";
import { seedQuotaFixture } from "./quotaFixtures";
import { readSavedData } from "./savedData";
import { settingRow } from "./settings";
import { focusOn, pressKey, pressWindowKey, typeInto } from "./windowKeys";

/**
 * Intent: the captain's ask of December 2026: "when a quota reading shows a
 * limit has reset earlier than it said, restart the work that limit stopped"
 * (docs/quota.md, "A limit that resets early"), behind a switch that ships on.
 *
 * The home is the built app, signed in to a Claude login of its own. The
 * computer is the helper as the work mode composes it, in this test's own
 * process, holding a setup token of the same login: an account whose only
 * readings are its own turns, so nothing on that computer can say its limit
 * is back. Claude's client named no email for that token, so its row shows
 * none and only the login's ids say it is the home's. Stand-ins: Claude's client there, which refuses for the week and
 * later answers, and the home's allowance reading, since nobody can make a
 * provider reset a limit early.
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** The login the home's account and the computer's token both spend, by the ids `signedInAs` writes. */
const LOGIN = { account: "account-one", organization: "org-shipyard" };
const TOKEN_NAME = "studio";
const BUILDER = { name: "builder", uid: (process.getuid?.() ?? userInfo().uid) + 1000 };
const TASK = "Fix the footer";
const ANSWER = "The footer is fixed.";
/** The computer goes by Claude's shipped list, since its client answers none. */
const MODEL = CLAUDE_MODELS.find(({ name }) => name.includes("Sonnet"));

const runs: HelperRun[] = [];
const apps: LaunchedApp[] = [];
test.afterEach(async () => {
  await Promise.all(runs.splice(0).map((run) => run.stop()));
  await catalogRefreshesSettled();
  for (const app of apps.splice(0)) await app.close();
});

/** Claude's client on the computer: refused for the week until `spent.until` is cleared. */
function claudeThere(spent: { until: number | undefined }) {
  const turns: { refused: boolean; text: string }[] = [];
  const { factory, attachments } = scriptedClaudeQuery({
    onInput: (message: SDKUserMessage, emit) => {
      const rolling =
        attachments.find((entry) => entry.emit === emit)?.options.extraArgs?.[
          "replay-user-messages"
        ] === null;
      const running = (state: "running" | "idle") =>
        rolling && emit({ type: "system", subtype: "session_state_changed", state });
      running("running");
      if (rolling)
        emit({
          type: "user",
          isReplay: true,
          uuid: message.uuid,
          message: message.message,
          parent_tool_use_id: null,
        });
      const { until } = spent;
      const content = (message.message as { content?: unknown }).content;
      turns.push({
        refused: until !== undefined,
        text: typeof content === "string" ? content : JSON.stringify(content ?? ""),
      });
      const result = (text: string, failed: boolean) => ({
        type: "result",
        subtype: "success",
        is_error: failed,
        result: text,
        total_cost_usd: 0.001,
        modelUsage: {},
      });
      void Promise.resolve().then(() => {
        if (until !== undefined) {
          emit({
            type: "rate_limit_event",
            rate_limit_info: {
              status: "rejected",
              resetsAt: Math.floor(until / 1000),
              rateLimitType: "seven_day",
            },
          });
          emit({ type: "assistant", message: { content: [] }, error: "rate_limit" });
          emit(result("You've hit your weekly limit.", true));
        } else {
          emit({
            type: "assistant",
            message: { content: [{ type: "text", text: ANSWER }] },
          });
          emit(result(ANSWER, false));
        }
        running("idle");
      });
    },
  });
  return { query: factory, turns };
}

/** A project where it lives, a bare repository on this disk, and the home's clone of it. */
function projectWithOrigin(): string {
  const root = scratchDir("infinitary-e2e-early-reset-");
  const origin = join(root, "origin.git");
  const git = (cwd: string, args: string[]) => execFileSync("git", args, { cwd });
  git(root, ["init", "--quiet", "--bare", "--initial-branch=main", origin]);
  const website = join(root, "website");
  git(root, ["clone", "--quiet", origin, website]);
  writeFileSync(join(website, "README.md"), "# website\n");
  git(website, ["add", "-A"]);
  git(website, ["-c", "user.name=E2E", "-c", "user.email=e2e@localhost", "commit", "-qm", "start"]);
  git(website, ["push", "--quiet", "origin", "HEAD:main"]);
  return website;
}

/** The home with its own Claude login, and a computer joined to it that holds a token of that login. */
async function homeAndComputer(spent: { until: number | undefined }) {
  process.env.PI_OFFLINE = "1";
  const app = await launchClaudeCrew({ prepareHome: signedInAs(LOGIN.account) });
  apps.push(app);
  const { page } = app;
  const invite = await page.evaluate(() => window.infinitary.devices.invite({ kind: "work" }));
  const dataDir = scratchDir("infinitary-e2e-early-reset-computer-");
  const joined = await joinHome({
    text: invite.link,
    dataDir,
    io: { say: () => {}, ask: async () => "yes" },
    device: { name: "Mac mini", user: BUILDER },
    timeoutMs: 5_000,
  });
  if (!joined.ok) throw new Error(joined.reason);

  const tokenDir = scratchDir("infinitary-e2e-early-reset-tokens-");
  writeFileSync(join(tokenDir, `${TOKEN_NAME}.token`), "sk-ant-oat01-e2e-early-reset\n", {
    mode: 0o600,
  });
  const terminal = join(scratchDir("infinitary-e2e-early-reset-claude-"), "terminal");
  mkdirSync(terminal, { mode: 0o700 });
  const claude = claudeThere(spent);
  const started = startHelper({
    dataDir,
    say: () => {},
    retryMs: [50],
    log: () => {},
    signIns: (start) =>
      startSignIns({
        ...start,
        accounts: (options) =>
          startComputerAccounts({
            ...options,
            tokenDir,
            tokenLoginProbe: async ({ configDir }) => {
              writeFileSync(
                join(configDir, POLICY_ANSWER_FILE),
                policyAnswerFile(LOGIN, Date.now()),
              );
              return {};
            },
            http: async () => ({ status: 404 }),
            clock: false,
            claude: {
              available: () => true,
              // A setup token serves only on a client whose version is known to take one.
              client: async () => ({
                state: "ready",
                executable: "/usr/local/bin/claude",
                version: DESCRIPTOR_CLIENT_FLOOR,
              }),
              configDir: () => terminal,
              run: async () => ({
                code: 0,
                stdout: JSON.stringify({ loggedIn: false }),
                stderr: "",
              }),
            },
            claudeList: {
              read: async () => {
                throw new Error(CLAUDE_CLIENT_MISSING_TEXT);
              },
            },
          }),
      }),
    conversations: (start) =>
      startConversations({
        ...start,
        watchFactories: (factories) => ({
          ...factories,
          claude: scriptedClaudeFactory({
            configDir: join(dataDir, "claude-config"),
            query: claude.query,
          }),
        }),
      }),
  });
  if (!started.ok) throw new Error(started.reason);
  runs.push(started.run);
  await expect
    .poll(() => started.run.state().contact, { timeout: FIRST_CONTACT_TIMEOUT_MS })
    .toBe("in-reach");

  const { deviceId } = joined.grant;
  const accountThere = () =>
    page.evaluate(
      async (id) =>
        (await window.infinitary.devices.signIns())
          .find((entry) => entry.deviceId === id)
          ?.signIns?.accounts.find((account) => account.providerId === "anthropic-claude"),
      deviceId,
    );
  // A new token file waits, paused, until its owner turns it on.
  await expect.poll(async () => (await accountThere())?.enabled, { timeout: 30_000 }).toBe(false);
  await page.evaluate(
    async ({ accountId, device }) => window.infinitary.accounts.setEnabled(accountId, true, device),
    { accountId: (await accountThere())?.id ?? "", device: deviceId },
  );
  await expect
    .poll(accountThere, { timeout: 30_000 })
    .toMatchObject({ enabled: true, connected: true });
  expect((await accountThere())?.tokenLogin?.login).not.toContain("@");
  return { app, page, deviceId, claude, accountThere };
}

/** The home reads its own login, `after` the stop, with all of the session and `week` percent of the week left. */
async function homeReads(app: LaunchedApp, stoppedAt: number, after: number, week: number) {
  const dir = await readInMain(() =>
    app.app.evaluate(() => process.env.INFINITARY_QUOTA_FIXTURE_DIR),
  );
  if (!dir) throw new Error("The app reads no allowance fixture.");
  const measuredAt = stoppedAt + after;
  const left = (id: string, label: string, percentRemaining: number, lasts: number) =>
    buildWindow({ id, label, percentRemaining, resetsAtMs: measuredAt + lasts, now: measuredAt });
  seedQuotaFixture(dir, {
    generatedAt: new Date(measuredAt).toISOString(),
    providers: [
      {
        provider: "claude",
        label: "Claude",
        accountId: CLAUDE_CREW_ACCOUNT,
        accountLabel: "Claude",
        status: "ok",
        stale: false,
        measuredAt,
        windows: [
          left("five_hour", "session", 100, 4 * 60 * MINUTE),
          left("seven_day", "weekly", week, 6 * DAY),
        ],
      },
    ],
  });
  await app.page.evaluate(() => window.infinitary.quota.refresh());
}

/** The captain's words, answered by a first mate turn that makes `calls`. */
async function ask(app: LaunchedApp, words: string, calls: ScriptedCall[]): Promise<void> {
  if (!app.mockProvider) throw new Error("Asking the first mate needs the mock provider");
  await waitForFirstmateIdle(app.page);
  const answer = app.mockProvider.scriptFirstmateTurn(
    served({ kind: "user", origin: "captain", body: renderWake(captainTurn(words, false)) }),
    calls,
  );
  const input = promptInput(app.page);
  await focusOn(input);
  await typeInto(input, words);
  await input.press("Enter");
  await expect
    .poll(answer.outcome, { timeout: 30_000 })
    .toMatchObject({ state: "closed", results: calls.map(() => expect.any(String)) });
}

async function openIntelligence(app: LaunchedApp, page: Page) {
  await pressWindowKey(app.app, ",", ["meta"]);
  const tab = page.locator('[role="tab"][id$="-tab-subscriptions"]');
  await focusOn(tab);
  await pressKey(tab, "Enter");
}

const earlyResetSwitch = (page: Page) =>
  settingRow(page, "early-reset").getByRole("switch", { name: m.settingsEarlyResetTitle() });

test("a task its computer's weekly limit stopped goes on by itself once the home reads that login with room", async () => {
  test.setTimeout(180_000);
  const spent: { until: number | undefined } = { until: Date.now() + 5 * DAY };
  const { app, page, deviceId, claude, accountThere } = await homeAndComputer(spent);
  const { repo } = await page.evaluate(
    async ({ path, device }) => {
      const result = await window.infinitary.repos.setup({ kind: "adopt", path, name: "website" });
      await window.infinitary.devices.runsOn(result.repo.id, device);
      return result;
    },
    { path: projectWithOrigin(), device: deviceId },
  );

  // e2e-typed-words: the captain asks for a task in the project that runs on the Mac mini
  const words = "Fix the footer in website.";
  await ask(app, words, [
    {
      name: "spawn_crewmate",
      args: {
        title: TASK,
        goal: ANSWER,
        user_words: words,
        repo_id: repo.id,
        shape: {
          skipped_plan_because: "A one-line fix",
          override_model_id: `${CLAUDE_PROVIDER_ID}/${MODEL?.id}`,
        },
      },
    },
  ]);
  await expect
    .poll(async () => (await accountThere())?.cutOff?.class, { timeout: 60_000 })
    .toBe("no_headroom");
  const held = (await accountThere())?.cutOff;
  if (!held?.resetsAt) throw new Error("The hold names no reset.");
  expect(held.resetsAt - held.since).toBeGreaterThan(4 * DAY);
  expect(claude.turns).toHaveLength(1);

  await openIntelligence(app, page);
  // The computer's accounts sit on its own tab, which is not the one Intelligence opens on.
  await showComputerAccounts(page, deviceId);
  const row = page.locator(`[data-device-sign-ins="${deviceId}"] [data-account-row]`);
  await expect(row).toHaveAttribute("data-hold", "no_headroom");
  await regionShot(row, test.info().outputPath("held.png"));
  // Off, a reading with room leaves the hold to its named reset.
  const toggle = earlyResetSwitch(page);
  await expect(toggle).toBeChecked();
  await focusOn(toggle);
  await pressKey(toggle, "Space");
  await expect(toggle).not.toBeChecked();
  await homeReads(app, held.since, 11 * MINUTE, 98);
  // On again, a reading of a week still spent leaves it too. One is read before
  // the switch goes on: from then on a report from the computer, at any moment,
  // has the home judge its newest reading, and one with room ends the hold.
  await homeReads(app, held.since, 12 * MINUTE, 0);
  await focusOn(toggle);
  await pressKey(toggle, "Space");
  await expect(toggle).toBeChecked();
  await homeReads(app, held.since, 13 * MINUTE, 0);
  expect((await accountThere())?.cutOff).toEqual(held);
  expect(claude.turns).toHaveLength(1);

  // Claude answers only from here on, so a hold either reading ended would show as a second refusal.
  spent.until = undefined;
  await homeReads(app, held.since, 14 * MINUTE, 98);
  await expect
    .poll(() => claude.turns.map((turn) => turn.refused), { timeout: 60_000 })
    .toEqual([true, false]);
  expect(claude.turns[1]?.text).toContain(PROVIDER_FAILED_RETRY_LINE);
  await expect.poll(async () => (await accountThere())?.cutOff).toBeUndefined();
  await expect(row).not.toHaveAttribute("data-hold", /./);
  await regionShot(row, test.info().outputPath("answering-again.png"));
  await test.info().attach("early-limit-reset", {
    body: JSON.stringify(
      {
        stoppedAt: new Date(held.since).toISOString(),
        namedReset: new Date(held.resetsAt).toISOString(),
        wentOnAt: new Date().toISOString(),
        turns: claude.turns.map(({ refused, text }) => ({ refused, text: text.slice(-200) })),
      },
      null,
      2,
    ),
    contentType: "application/json",
  });
});

test("the early reset switch ships on, and a restart keeps it off once turned off by keys", async () => {
  const userDataDir = scratchDir("infinitary-e2e-early-reset-switch-");
  const saved = () => readSavedData(userDataDir, (db) => new SettingsStore(db).getEarlyReset());
  const first = await launchApp({ userDataDir, withMockProvider: true });
  apps.push(first);
  await openIntelligence(first, first.page);
  const toggle = earlyResetSwitch(first.page);
  await expect(toggle).toBeChecked();
  await focusOn(toggle);
  await pressKey(toggle, "Space");
  await expect(toggle).not.toBeChecked();
  expect(saved()).toBe(false);
  await first.close();

  const again = await launchApp({ userDataDir, withMockProvider: true });
  apps.push(again);
  await openIntelligence(again, again.page);
  await expect(earlyResetSwitch(again.page)).not.toBeChecked();
});
