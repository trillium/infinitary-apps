import { expect, type Locator, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import type { ScreenStep } from "../../src/shared/fork_screenStep";
import * as m from "../../src/shared/i18n/messages.generated";
import {
  ACCESSIBILITY_ID,
  ACCESSIBILITY_TITLE,
  ADS_ID,
  ADS_TITLE,
  BROWSER_ID,
  BROWSER_TITLE,
  DIALOG_ID,
  DIALOG_TITLE,
  MIC_ID,
  MIC_TITLE,
  PLAIN_ID,
  PLAIN_TITLE,
} from "../fixtures/fork_screenSteps";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { heroShot, regionShot, windowShot } from "./pictures";
import { settingRow } from "./settings";
import { cardLeave, expectNoCard, showCard, shownCard, stageAtRest } from "./stack";
import { commandSearch, pressWindowKey, runFromSearch } from "./windowKeys";

/**
 * The captain's ask under FORK-1511 ("a queue so that cards that have user
 * interface interactions can be handled by me and an interactive agent one by
 * one": a marked card says Screen
 * step and where in its head, the Screen steps command pages through only the marked cards, and Escape returns
 * to every card. The pictures it saves under evidence/ are the change's
 * pictures.
 */

function seeded(marked = true) {
  const userDataDir = scratchDir("infinitary-screen-steps-");
  const db = openDatabase(userDataDir);
  try {
    const cards = new CardStore(db);
    const base = {
      author: "firstmate" as const,
      meta: "firstmate",
      priority: 25,
      status: "ready" as const,
      actions: [],
    };
    cards.upsert({
      ...base,
      id: PLAIN_ID,
      title: PLAIN_TITLE,
      body: "<p>Pick one.</p>",
      createdAt: 1000,
    });
    cards.upsert({
      ...base,
      id: BROWSER_ID,
      title: BROWSER_TITLE,
      body: "<p>The sign-in page is open in the task browser.</p>",
      createdAt: 1001,
      ...(marked && {
        screenStep: {
          where: "task browser",
          kind: "sign-in",
          open: "https://github.com/login",
          whyOnlyYou: "Only you hold the password and the code.",
        },
      }),
    });
    cards.upsert({
      ...base,
      id: MIC_ID,
      title: MIC_TITLE,
      body: "<p>Handy needs the microphone switch.</p>",
      createdAt: 1002,
      ...(marked && {
        screenStep: {
          where: "MacBook",
          kind: "privacy-switch",
          open: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
          whyOnlyYou: "Only you can turn on a privacy switch.",
        },
      }),
    });
    return userDataDir;
  } finally {
    db.close();
  }
}

/** Outlines what the change draws, for the pictures kept as evidence. */
const outline = (...targets: Locator[]) =>
  Promise.all(
    targets.map((target) =>
      target.evaluate((node) => {
        node.style.outline = "2px dashed #ff3b81";
        node.style.outlineOffset = "2px";
      }),
    ),
  );

test("the same cards with no step drawn show no tag, no strip and no position line", async () => {
  const { page, close } = await launchApp({ userDataDir: seeded(false) });
  try {
    await expect(page.locator("[data-card-layer]")).toBeVisible();
    await showCard(page, BROWSER_TITLE);
    await stageAtRest(page);
    const shown = page.locator('[data-card-layer] [data-stage-entry="shown"]');
    await expect(shown.locator("[data-card-screen-step]")).toHaveCount(0);
    await expect(shown.locator("[data-card-screen-step-strip]")).toHaveCount(0);
    await expect(shown.locator("[data-card-screen-step-position]")).toHaveCount(0);
    await regionShot(
      shown.getByRole("region").first(),
      test.info().outputPath("evidence/screen-steps-before.png"),
    );
    await showCard(page, MIC_TITLE);
    await stageAtRest(page);
    await regionShot(
      shownCard(page, MIC_TITLE),
      test.info().outputPath("evidence/screen-steps-pane-before.png"),
    );
  } finally {
    await close();
  }
});

test("a card that needs the captain's screen says so, and the Screen steps command pages through only those cards", async () => {
  const { app, page, close } = await launchApp({ userDataDir: seeded() });
  const evidence = (name: string) => test.info().outputPath(`evidence/${name}`);
  try {
    const head = page.locator("[data-card-screen-step]");
    await expect(page.locator("[data-card-layer]")).toBeVisible();
    await runFromSearch(app, page, "cards.screen-steps");
    await stageAtRest(page);
    // This test home's own computer is not named MacBook, so the task browser's step comes first.
    const browser = shownCard(page, BROWSER_TITLE);
    await expect(browser).toBeVisible();
    await expect(head).toContainText(m.cardScreenStep({ where: m.cardScreenStepWhereBrowser() }));
    await expect(page.locator("[data-card-screen-step-position]")).toHaveText(
      m.cardScreenStepsBanner({ position: "1", count: "2" }),
    );
    await regionShot(browser, evidence("screen-steps-browser-after.png"));
    await heroShot(app, page, {
      region: browser,
      name: "cards-name-the-screen-step",
      dir: evidence("hero"),
    });
    await outline(
      head.first(),
      page.locator("[data-card-screen-step-position]").first(),
      page.locator("[data-card-screen-step-strip]").first(),
    );
    await regionShot(browser, evidence("screen-steps-browser-after-marked.png"));

    await page.getByRole("button", { name: "Next card", exact: true }).click();
    await stageAtRest(page);
    const mic = shownCard(page, MIC_TITLE);
    await expect(mic).toBeVisible();
    await expect(head).toContainText(m.cardScreenStep({ where: "MacBook" }));
    await outline(
      head.first(),
      page.locator("[data-card-screen-step-position]").first(),
      page.locator("[data-card-screen-step-strip]").first(),
    );
    // The Settings pane button is drawn only in a Mac's window.
    const openPane = page.getByRole("button", { name: m.cardScreenStepOpenPane() });
    if (await openPane.count()) await outline(openPane);
    await regionShot(mic, evidence("screen-steps-pane-after.png"));

    await page.keyboard.press("Escape");
    await expect(page.locator("[data-card-screen-step-position]")).toHaveCount(0);
    await stageAtRest(page);
    await expect(
      shownCard(page, PLAIN_TITLE).or(shownCard(page, BROWSER_TITLE)).or(mic),
    ).toBeVisible();
  } finally {
    await close();
  }
});

/**
 * FORK-1935, the captain's words: only point-and-click tasks take a screen
 * lock before the captain is asked for a go, so no two of them overlap, while
 * "interceptor tasks that did not need to point and click or type" run
 * alongside. Two tasks each have a MacBook step that needs pointer or keys;
 * a third task's MacBook step and a task-browser sign-in need neither.
 */
function lockSeeded({ handyAgain = false } = {}) {
  const userDataDir = scratchDir("infinitary-screen-lock-");
  const db = openDatabase(userDataDir);
  try {
    const tasks = new TaskService({ db, strict: true });
    for (const [id, title] of [
      ["task-handy", "Turn on Handy's microphone"],
      ["task-ci-user", "Approve the ci user's macOS dialog"],
      ["task-ads", "Read the Google Ads tag"],
    ] as const)
      seedTask(tasks, { id, title, status: "queued", startPolicy: "on-request" });
    const cards = new CardStore(db);
    const base = {
      author: "firstmate" as const,
      meta: "firstmate",
      priority: 25,
      status: "ready" as const,
      actions: [],
    };
    const step = (where: string, rest: Omit<ScreenStep, "where">): ScreenStep => ({
      where,
      ...rest,
    });
    cards.upsert({
      ...base,
      id: PLAIN_ID,
      title: PLAIN_TITLE,
      body: "<p>Pick one.</p>",
      createdAt: 1000,
    });
    cards.upsert({
      ...base,
      id: BROWSER_ID,
      title: BROWSER_TITLE,
      body: "<p>The sign-in page is open in the task browser.</p>",
      createdAt: 1001,
      screenStep: step("task browser", {
        kind: "sign-in",
        input: "none",
        open: "https://github.com/login",
        whyOnlyYou: "Only you hold the password and the code.",
      }),
    });
    cards.upsert({
      ...base,
      id: MIC_ID,
      taskId: "task-handy",
      title: MIC_TITLE,
      body: "<p>Handy needs the microphone switch in System Settings.</p>",
      createdAt: 1002,
      screenStep: step("MacBook", {
        kind: "privacy-switch",
        input: "pointer",
        open: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
        whyOnlyYou: "Only you can turn on a privacy switch.",
      }),
    });
    cards.upsert({
      ...base,
      id: DIALOG_ID,
      taskId: "task-ci-user",
      title: DIALOG_TITLE,
      body: "<p>macOS asks once whether the ci user may control the computer.</p>",
      createdAt: 1003,
      screenStep: step("macbook", {
        kind: "by-hand",
        input: "pointer",
        whyOnlyYou: "Only you can answer a macOS dialog.",
      }),
    });
    cards.upsert({
      ...base,
      id: ADS_ID,
      taskId: "task-ads",
      title: ADS_TITLE,
      body: "<p>The agent read the tag id through Interceptor; check it matches.</p>",
      createdAt: 1004,
      screenStep: step("MacBook", {
        kind: "look",
        input: "none",
        open: "https://ads.google.com/",
        whyOnlyYou: "Only you can say the tag is the right one.",
      }),
    });
    if (handyAgain)
      cards.upsert({
        ...base,
        id: ACCESSIBILITY_ID,
        taskId: "task-handy",
        title: ACCESSIBILITY_TITLE,
        body: "<p>Handy also needs the accessibility switch in System Settings.</p>",
        createdAt: 1005,
        screenStep: step("MacBook", {
          kind: "privacy-switch",
          input: "pointer",
          open: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
          whyOnlyYou: "Only you can turn on a privacy switch.",
        }),
      });
    return userDataDir;
  } finally {
    db.close();
  }
}

const listView = (page: Page, to: "list" | "stack") =>
  page.locator(`[data-card-view-switch] [data-card-view="${to}"] button`).click();
const listRows = (page: Page) => page.locator("[data-card-list-resting]").getByRole("option");
const motionsDone = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((motion) => motion.effect?.getComputedTiming().endTime !== Infinity)
        .map((motion) => motion.finished.catch(() => undefined)),
    ),
  );

test("a step that needs pointer or keys waits while another task's such step on that computer is open", async () => {
  const { app, page, close } = await launchApp({ userDataDir: lockSeeded() });
  const evidence = (name: string) => test.info().outputPath(`evidence/${name}`);
  try {
    await resizeWindow(app, page, { width: 1280, height: 860 });
    await expect(page.locator("[data-card-layer]")).toBeVisible();
    // The core holds all five; the window holds the waiting one back.
    await expect
      .poll(async () => (await page.evaluate(() => window.infinitary.cards.list())).length)
      .toBe(5);
    await listView(page, "list");
    await expect(listRows(page)).toHaveCount(4);
    await expect(listRows(page).filter({ hasText: DIALOG_TITLE })).toHaveCount(0);
    for (const title of [PLAIN_TITLE, BROWSER_TITLE, MIC_TITLE, ADS_TITLE])
      await expect(listRows(page).filter({ hasText: title })).toHaveCount(1);
    await motionsDone(page);
    await outline(listRows(page).filter({ hasText: MIC_TITLE }));
    await regionShot(page.locator("[data-card-list-resting]"), evidence("lock-list-after.png"));
    await windowShot(page, evidence("lock-window-list-after.png"));
    await listView(page, "stack");

    // Command search still finds the waiting step, and says what it waits for.
    const search = commandSearch(page);
    await pressWindowKey(app, "k", ["meta"]);
    await search.field.fill("macOS dialog");
    const waitingRow = search.rows.filter({ hasText: DIALOG_TITLE });
    await expect(waitingRow).toContainText(m.shellCardSearchWaitsScreen({ where: "macbook" }));
    await outline(waitingRow);
    await windowShot(page, evidence("lock-search-after.png"));
    await page.keyboard.press("Escape");
    await expect(search.dialog).toBeHidden();

    await runFromSearch(app, page, "cards.screen-steps");
    await stageAtRest(page);
    const banner = page.locator("[data-card-screen-step-position]");
    await expect(banner).toHaveText(m.cardScreenStepsBanner({ position: "1", count: "3" }));
    await outline(banner.first());
    await windowShot(page, evidence("lock-queue-after.png"));
    await page.keyboard.press("Escape");
    await expect(banner).toHaveCount(0);

    // The holder ends: the waiting step comes onto the stack.
    await page.evaluate((id) => window.infinitary.cards.close(id), MIC_ID);
    await expectNoCard(page, MIC_TITLE);
    await listView(page, "list");
    await expect(listRows(page).filter({ hasText: DIALOG_TITLE })).toHaveCount(1);
    await motionsDone(page);
    await outline(listRows(page).filter({ hasText: DIALOG_TITLE }));
    await regionShot(page.locator("[data-card-list-resting]"), evidence("lock-list-freed.png"));

    // Settings, General's Show screen steps row says what the switch now also holds back.
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "General", exact: true }).click();
    const row = settingRow(page, "screen-steps");
    await expect(row).toContainText(m.settingsAppearanceScreenStepsDescription());
    await row.scrollIntoViewIfNeeded();
    // Inside the row's edge, since the picture is cropped to the row.
    await row.evaluate((node) => {
      node.style.outline = "2px dashed #ff3b81";
      node.style.outlineOffset = "-3px";
    });
    await regionShot(row, evidence("lock-settings-after.png"));
  } finally {
    await close();
  }
});

test("a waiting step comes onto the stack once the step holding its computer is put aside", async () => {
  const { page, close } = await launchApp({ userDataDir: lockSeeded() });
  try {
    await expect(page.locator("[data-card-layer]")).toBeVisible();
    await listView(page, "list");
    await expect(listRows(page).filter({ hasText: MIC_TITLE })).toHaveCount(1);
    await expect(listRows(page).filter({ hasText: DIALOG_TITLE })).toHaveCount(0);
    await listView(page, "stack");
    await showCard(page, MIC_TITLE);
    await stageAtRest(page);
    await cardLeave(page).click();
    await expect(shownCard(page, MIC_TITLE)).toBeHidden();
    await showCard(page, DIALOG_TITLE);
  } finally {
    await close();
  }
});

// The review of FORK-1935: when the holding task's first step ended, the other task's older step
// took the MacBook, and the holder's next step, which the captain may be working on, left the stack.
test("the task holding a computer keeps it while its next step there is open, after its first one ends", async () => {
  const { app, page, close } = await launchApp({ userDataDir: lockSeeded({ handyAgain: true }) });
  const evidence = (name: string) => test.info().outputPath(`evidence/${name}`);
  try {
    await resizeWindow(app, page, { width: 1280, height: 860 });
    await expect(page.locator("[data-card-layer]")).toBeVisible();
    await listView(page, "list");
    await expect(listRows(page).filter({ hasText: ACCESSIBILITY_TITLE })).toHaveCount(1);
    await expect(listRows(page).filter({ hasText: DIALOG_TITLE })).toHaveCount(0);

    await page.evaluate((id) => window.infinitary.cards.close(id), MIC_ID);
    await expect(listRows(page).filter({ hasText: MIC_TITLE })).toHaveCount(0);
    await expect(listRows(page).filter({ hasText: ACCESSIBILITY_TITLE })).toHaveCount(1);
    await expect(listRows(page).filter({ hasText: DIALOG_TITLE })).toHaveCount(0);
    await motionsDone(page);
    await outline(listRows(page).filter({ hasText: ACCESSIBILITY_TITLE }));
    await regionShot(
      page.locator("[data-card-list-resting]"),
      evidence("lock-list-holder-keeps.png"),
    );

    // Its last step there ends: the waiting step comes onto the stack.
    await page.evaluate((id) => window.infinitary.cards.close(id), ACCESSIBILITY_ID);
    await expect(listRows(page).filter({ hasText: ACCESSIBILITY_TITLE })).toHaveCount(0);
    await expect(listRows(page).filter({ hasText: DIALOG_TITLE })).toHaveCount(1);
  } finally {
    await close();
  }
});
