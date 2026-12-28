import { expect, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import * as m from "../../src/shared/i18n/messages.generated";
import {
  BROWSER_ID,
  BROWSER_TITLE,
  MIC_ID,
  MIC_TITLE,
  PLAIN_ID,
  PLAIN_TITLE,
} from "../fixtures/screenSteps";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { heroShot, regionShot } from "./pictures";
import { shownCard, stageAtRest } from "./stack";
import { runFromSearch } from "./windowKeys";

/**
 * The captain's ask under FORK-1511 ("a queue so that cards that have user
 * interface interactions can be handled by me and an interactive agent one by
 * one") and the link he asked for in its thread: a marked card says Screen
 * step and where in its head, its strip links to the exact Settings pane, the
 * Screen steps command pages through only the marked cards, and Escape returns
 * to every card. The pictures it saves under evidence/ are the change's
 * pictures.
 */

function seeded() {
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
      screenStep: {
        where: "task browser",
        kind: "sign-in",
        open: "https://github.com/login",
        whyOnlyYou: "Only you hold the password and the code.",
      },
    });
    cards.upsert({
      ...base,
      id: MIC_ID,
      title: MIC_TITLE,
      body: "<p>Handy needs the microphone switch.</p>",
      createdAt: 1002,
      screenStep: {
        where: "MacBook",
        kind: "privacy-switch",
        open: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
        whyOnlyYou: "Only you can turn on a privacy switch.",
      },
    });
    return userDataDir;
  } finally {
    db.close();
  }
}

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

    await page.getByRole("button", { name: "Next card", exact: true }).click();
    await stageAtRest(page);
    const mic = shownCard(page, MIC_TITLE);
    await expect(mic).toBeVisible();
    await expect(head).toContainText(m.cardScreenStep({ where: "MacBook" }));
    // The Settings pane button is drawn only in a Mac's window.
    await expect(page.getByText(m.cardScreenStepOpenPane())).toHaveCount(
      process.platform === "darwin" ? 1 : 0,
    );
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
