import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { seatSiblingLine } from "../../src/core/orchestrator/firstmateSeat";
import { usedAnywayLine } from "../../src/core/orchestrator/fork_useAnywayCard";
import { firstmatePauseTitle } from "../../src/core/orchestrator/hostCards";
import { openDatabase } from "../../src/core/storage/db";
import { TaskStore } from "../../src/core/storage/taskRecords";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { anywayLabel, ruleHeldSentence } from "../../src/shared/fork_useAnyway";
import * as m from "../../src/shared/i18n/messages.generated";
import { CLAUDE_PROVIDER_ID } from "../../src/shared/providers";
import { scratchDir } from "../helpers/scratchDirs";
import { launchClaudeCrew, type OtherClaude } from "./claudeCrew";
import { CLAUDE_SEAT_ACCOUNT, launchClaudeSeat, type OtherClaudeSeat, say } from "./claudeSeat";
import { cardBody } from "./frames";
import type { LaunchedApp } from "./launch";
import { resizeWindow } from "./layout";
import {
  ANSWER_PROMPT_MARKER,
  MOCK_ANSWER_TITLE,
  type MockProviderServer,
  startMockProvider,
} from "./mockProvider";
import { heroShot, regionShot } from "./pictures";
import {
  expandDock,
  expectRecordBody,
  feedLine,
  hideRecord,
  nowFrame,
  pressRow,
  recordBarButton,
  recordCard,
} from "./rails";
import { readSavedData } from "./savedData";
import { settingRow } from "./settings";
import { shownCard } from "./stack";
import { claudeStarter } from "./starters";
import { pressKey, pressWindowKey } from "./windowKeys";

/**
 * Use anyway (FORK-1915, docs/use-when.md "Use anyway"), from the captain's
 * ask for a way to prove to the first mate that an account it is not taking
 * still has inference left. A Claude
 * account with room that only its Use when rule holds is named on the first
 * mate's spent-allowance card and on a task's could-not-start line, each with
 * one click that sets the rule aside until the account's next reset for that
 * work alone: the rule keeps holding every other task, its agent cap included.
 */

const SIZE = { width: 1280, height: 860 };
/** Where a run keeps its pictures beside the runner's own output, for the change's evidence. */
const PICTURES = process.env.FORK_USE_ANYWAY_PICTURES;
const picture = (name: string) =>
  PICTURES ? join(PICTURES, `${name}.png`) : test.info().outputPath(`${name}.png`);
/** "Use anyway until 6pm": a time of day as the allowance words write one. */
const USE_UNTIL = /^Use anyway until \d{1,2}(:\d{2})?(am|pm)$/;

/** A line that starts with `words`: the part of it the spec can compose. */
function startingWith(words: string): RegExp {
  return new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
}

/** The account's live passes as its row reads them. */
const passesOn = async (page: Page, account: string) =>
  (await page.evaluate(() => window.infinitary.accounts.useWhen())).state?.[account]?.passes ?? [];

async function openSubscriptions(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Intelligence", exact: true }).click();
}

const OTHER_SEAT: OtherClaudeSeat = {
  id: "acct_claude_seat_two",
  email: "mate@example.com",
  percentRemaining: 40,
};
/** The names a person gives the two accounts; an email as a name is drawn under a bar. */
const SEAT_NAME = "Personal";
const OTHER_NAME = "Work";

let launched: LaunchedApp | undefined;
let mockProvider: MockProviderServer | undefined;

test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
  await mockProvider?.close();
  mockProvider = undefined;
});

test("the first mate's card names the rule holding an account with room, and one click moves the first mate there", async () => {
  test.setTimeout(4 * 60_000);
  const mock = await startMockProvider();
  mockProvider = mock;
  launched = await launchClaudeSeat({ mockProvider: mock, otherClaude: OTHER_SEAT });
  const { app, page } = launched;
  await resizeWindow(app, page, SIZE);
  for (const [account, name] of [
    [CLAUDE_SEAT_ACCOUNT, SEAT_NAME],
    [OTHER_SEAT.id, OTHER_NAME],
  ] as const)
    await page.evaluate(([id, to]) => window.infinitary.accounts.rename(id, to), [
      account,
      name,
    ] as const);
  // The second account serves only when the captain says, so its rule alone keeps the first mate off it.
  await page.evaluate(
    (account) => window.infinitary.accounts.setUseWhen(account, { use: "say", when: [] }),
    OTHER_SEAT.id,
  );
  // Only the next request meets the spent plan: the seat's account holds it until its reset.
  mock.cutClaudeSeat({ class: "no_headroom", resetsAt: Date.now() + 2 * 3600_000, once: true });
  const words = `plot the tide ${ANSWER_PROMPT_MARKER}`;
  await say(page, words);

  const title = firstmatePauseTitle("no_headroom", "Claude");
  await expect(shownCard(page, title)).toBeVisible({ timeout: 60_000 });
  const body = cardBody(page, title).locator("body");
  // Its words name the account with room and the rule, in place of every account counted as spent.
  await expect(body).toContainText(
    ruleHeldSentence({
      label: OTHER_NAME,
      left: OTHER_SEAT.percentRemaining,
      by: "say",
      agents: 0,
    }),
  );
  const use = shownCard(page, title).getByRole("button", { name: USE_UNTIL });
  await expect(use).toBeVisible();
  await regionShot(shownCard(page, title), picture("fm-card-after"));
  // The release note's hero pair is taken only when a run asks for it (docs/testing.md "A hero picture").
  if (process.env.FORK_USE_ANYWAY_HERO)
    await heroShot(app, page, { region: shownCard(page, title), name: "use-an-account-anyway" });

  // By its key hint, as a person at the keyboard presses the card's default.
  await pressWindowKey(app, "1", ["meta"]);
  // The other account answers the words the spent one could not, now.
  const titles = () =>
    page.evaluate(async () => (await window.infinitary.cards.list()).map((card) => card.title));
  await expect.poll(titles, { timeout: 60_000 }).toContain(MOCK_ANSWER_TITLE);
  expect(await titles()).not.toContain(title);
  // The pass the click set ends at the account's next reset, and the feed names it.
  const [pass, ...others] = await passesOn(page, OTHER_SEAT.id);
  if (!pass) throw new Error("The click set no pass on the account.");
  expect(pass.for).toBe("firstmate");
  expect(others).toEqual([]);
  await expect(feedLine(page, usedAnywayLine(OTHER_NAME, pass.until))).toBeVisible({
    timeout: 20_000,
  });
  await expect(feedLine(page, startingWith(seatSiblingLine(OTHER_NAME, "")))).toBeVisible({
    timeout: 20_000,
  });

  // The account's row says its rule is set aside for the first mate, beside the rule that still
  // holds the crew's work, and the switch that offers it ships on.
  await openSubscriptions(page);
  const row = page.locator(`[data-account-row="${OTHER_SEAT.id}"]`);
  await expect(row.locator("[data-use-anyway-tag]")).toHaveText(
    startingWith(
      m.settingsUseWhenTagUsedAnyway({ who: m.settingsUseAnywayForFirstMate(), time: "" }),
    ),
    { timeout: 30_000 },
  );
  await expect(row.locator("[data-use-when-tag]")).toHaveText(m.settingsUseWhenTagSay());
  // The longest tag stays in its own column, clear of the account's meters.
  const tagBox = await row.locator("[data-use-anyway-tag]").boundingBox();
  const metersBox = await row.getByTestId("quota-micro-meter").first().boundingBox();
  if (!tagBox || !metersBox) throw new Error("The account's tag or its meters are not drawn.");
  expect(tagBox.x + tagBox.width).toBeLessThanOrEqual(metersBox.x);
  await regionShot(row, picture("row-after"));
  const offer = settingRow(page, "use-anyway");
  await expect(offer.getByRole("switch", { name: m.settingsUseAnywayTitle() })).toBeChecked();
  await regionShot(offer, picture("switch-after"));
});

const OTHER_CREW: OtherClaude = {
  id: "acct_claude_second",
  label: "Personal B",
  percentRemaining: 40,
};
const OPUS = claudeStarter("high");
/** Personal B's rule: one agent at once, which the idle crewmate on it already fills. */
const CAP = { k: "agents", max: 1 } as const;

test("a task's could-not-start line names the rule holding an account with room, and one click starts that task alone there", async () => {
  test.setTimeout(4 * 60_000);
  const userDataDir = scratchDir("infinitary-use-anyway-record-");
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true });
  // One crewmate already on the second account fills its cap of one, though it is idle.
  seedTask(tasks, {
    id: "on-personal-b",
    title: "A crewmate idle on Personal B",
    status: "idle",
    accountId: OTHER_CREW.id,
  });
  for (const [id, title] of [
    ["held-start", "Every CI job declares a time limit"],
    ["other-start", "The link checker runs on every push"],
  ] as const)
    seedTask(tasks, {
      id,
      title,
      status: "queued",
      startPolicy: "on-request",
      shape: {
        kind: "chore",
        skipped_plan_because: "A small chore",
        override_model_id: `${CLAUDE_PROVIDER_ID}/${OPUS.id}`,
      },
    });
  db.close();
  launched = await launchClaudeCrew({
    userDataDir,
    // The crew's own Claude account is spent, so only Personal B has room.
    allowance: { percentRemaining: 0 },
    otherClaude: OTHER_CREW,
  });
  const { app, page } = launched;
  await resizeWindow(app, page, SIZE);
  await page.evaluate(
    ({ account, cap }) =>
      window.infinitary.accounts.setUseWhen(account, { use: "rules", when: [cap] }),
    { account: OTHER_CREW.id, cap: CAP },
  );

  await expandDock(page, "now");
  const keyOf = (id: string) =>
    page.evaluate(async (task) => (await window.infinitary.tasks.detail(task)).key, id);
  const openHeld = async (id = "held-start") => {
    const backlog = nowFrame(page).locator('[data-now-group-header="backlog"]');
    if ((await backlog.getAttribute("aria-expanded")) === "false")
      await backlog.evaluate((el) => (el as HTMLElement).click());
    await pressRow(page, await keyOf(id));
    await expect(recordCard(page)).toHaveAttribute("data-task-record", id);
    await expectRecordBody(page);
  };
  await openHeld();
  await recordBarButton(page, "next").click();
  // The start settles back in the backlog; the record is opened on it again.
  const offered = (id = "held-start") =>
    page.evaluate(
      async (task) => (await window.infinitary.tasks.detail(task)).startNotice?.pass,
      id,
    );
  await expect
    .poll(async () => (await offered())?.account, { timeout: 60_000 })
    .toBe(OTHER_CREW.id);
  const until = (await offered())?.until;
  if (until === undefined)
    throw new Error("The start notice offers no reset to use the account until.");
  if ((await recordCard(page).count()) === 0) await openHeld();

  const notice = recordCard(page).locator("[data-record-start-notice]");
  await expect(notice).toContainText(
    ruleHeldSentence({
      label: OTHER_CREW.label,
      left: OTHER_CREW.percentRemaining,
      by: CAP,
      agents: 1,
    }),
    { timeout: 60_000 },
  );
  const use = recordCard(page)
    .locator('[data-record-slot="use-anyway"]')
    .getByRole("button", { name: anywayLabel(until), exact: true });
  await expect(use).toBeVisible();
  await regionShot(recordCard(page), picture("record-after"));

  // Switched off, the offer the notice saved draws no button and the request sets no pass.
  await page.evaluate(() => window.infinitary.accounts.setAnywayOffer(false));
  await hideRecord(page).click();
  await expect(recordCard(page)).toHaveCount(0);
  await openHeld();
  await expect(notice).toContainText(
    ruleHeldSentence({
      label: OTHER_CREW.label,
      left: OTHER_CREW.percentRemaining,
      by: CAP,
      agents: 1,
    }),
  );
  await expect(recordCard(page).locator('[data-record-slot="use-anyway"]')).toHaveCount(0);
  const refused = await page.evaluate(
    (account) =>
      window.infinitary.accounts.passAnyway(account, "held-start").then(
        () => false,
        () => true,
      ),
    OTHER_CREW.id,
  );
  expect(refused).toBe(true);
  expect(await passesOn(page, OTHER_CREW.id)).toEqual([]);
  // Switched back on, it is offered again.
  await page.evaluate(() => window.infinitary.accounts.setAnywayOffer(true));
  await hideRecord(page).click();
  await expect(recordCard(page)).toHaveCount(0);
  await openHeld();
  await expect(use).toBeVisible();

  // By keys: Shift+Tab from Try again reaches it, and Enter presses it.
  await pressKey(recordBarButton(page, "next"), "Shift+Tab");
  await expect(use).toBeFocused();
  await pressKey(use, "Enter");
  await expect
    .poll(
      async () => {
        const task = await page.evaluate(() => window.infinitary.tasks.detail("held-start"));
        return { status: task.status, notice: task.startNotice ?? null };
      },
      { timeout: 60_000 },
    )
    .toEqual({ status: "active", notice: null });
  // It runs on the account its rule held, now set aside until that account's reset.
  // The record's account is written at dispatch, after the status turns active.
  await expect
    .poll(
      () =>
        readSavedData(userDataDir, (saved) => new TaskStore(saved).get("held-start"))?.accountId,
      { timeout: 30_000 },
    )
    .toBe(OTHER_CREW.id);
  await regionShot(recordCard(page), picture("record-started"));

  // The pass is that task's alone: another task still meets the rule, its cap now over by one.
  const key = await keyOf("held-start");
  await hideRecord(page).click();
  await expect(recordCard(page)).toHaveCount(0);
  await openHeld("other-start");
  await recordBarButton(page, "next").click();
  await expect
    .poll(async () => (await offered("other-start"))?.account, { timeout: 60_000 })
    .toBe(OTHER_CREW.id);
  const other = await page.evaluate(() => window.infinitary.tasks.detail("other-start"));
  expect(other.status).toBe("open");
  expect(other.startNotice?.reason).toContain(
    ruleHeldSentence({
      label: OTHER_CREW.label,
      left: OTHER_CREW.percentRemaining,
      by: CAP,
      agents: 2,
    }),
  );

  // The account's row and Why this account name the task the pass is for, beside the full cap.
  await openSubscriptions(page);
  const row = page.locator(`[data-account-row="${OTHER_CREW.id}"]`);
  await expect(row.locator("[data-use-anyway-tag]")).toHaveText(
    startingWith(m.settingsUseWhenTagUsedAnyway({ who: key, time: "" })),
    { timeout: 30_000 },
  );
  await expect(row.locator("[data-use-when-tag]")).toHaveText(
    m.settingsUseWhenTagFull({ agents: "2", max: "1" }),
  );
  await regionShot(row, picture("row-task-after"));
  await row
    .getByRole("button", { name: m.settingsSubscriptionsRowActions({ account: OTHER_CREW.label }) })
    .click();
  const whyItem = page.locator('[data-menu-item="why-account"]');
  await whyItem.click();
  await expect(whyItem).toHaveCount(0);
  const why = page.locator(`[data-use-when-why="${OTHER_CREW.id}"]`);
  await expect(why).toContainText(
    m.settingsUseWhenWhyUsedAnyway({ who: key, time: "" }).slice(0, -2),
  );
  await regionShot(why, picture("why-after"));
});
