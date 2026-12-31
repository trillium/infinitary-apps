import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { leaveSettings } from "./handoverCards";
import { launchApp } from "./launch";
import { settingRow, settingsSection } from "./settings";
import { SHOWN_ENTRY, shownCard } from "./stack";
import { commandSearch, pressKey, pressWindowKey } from "./windowKeys";

/**
 * Reading a card aloud on the Mac (docs/card-authoring.md, "Reading a card aloud"), from INA-167's approved plan and
 * its Mac part: ⌥⌘R, the `cards.read-aloud` command, reads the shown card through the main process's keys and again
 * stops it; "The ability to do this should be gated behind a flag in settings", so Settings → Appearance turns Read
 * cards aloud off, which takes the speaker away, refuses the key and is kept across a restart. The speech engine is
 * stood in at the Web Speech API, so the journey speaks nothing aloud; what the strip and the reading rules do is the
 * browser test's (tests/browser/card-read-aloud.test.tsx).
 */

const TITLE = "The weekly report is ready to send";

type Spoken = { said: string[]; cancels: number };

/** The Web Speech API's engine as the reader reaches it: it records each line and never ends one by itself. */
async function standInSpeech(page: Page): Promise<void> {
  await page.evaluate(() => {
    const spoken: Spoken = { said: [], cancels: 0 };
    (window as unknown as { spoken: Spoken }).spoken = spoken;
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak: (utterance: SpeechSynthesisUtterance) => spoken.said.push(utterance.text),
        cancel: () => {
          spoken.cancels += 1;
        },
        getVoices: () => [],
      },
    });
  });
}

const spoken = (page: Page) =>
  page.evaluate(() => (window as unknown as { spoken: Spoken }).spoken.said);
const speaker = (page: Page) => page.locator(`${SHOWN_ENTRY} [data-card-read-aloud]`);
const strip = (page: Page) => page.locator(`${SHOWN_ENTRY} [data-card-reading]`);
const readSwitch = (page: Page) => settingRow(page, "read-cards-aloud").getByRole("switch");

async function openAppearance(page: Page): Promise<void> {
  await page.getByRole("button", { name: m.shellTopBarSettings(), exact: true }).click();
  await page.getByRole("tab", { name: m.panelSettingsAppearance(), exact: true }).click();
  await expect(settingsSection(page, "appearance")).toBeVisible();
}

test("⌥⌘R reads the shown card aloud and stops it, and Read cards aloud off takes it away across a restart", async () => {
  const userDataDir = scratchDir("infinitary-read-aloud-");
  const db = openDatabase(userDataDir);
  new CardStore(db).upsert({
    id: "weekly-report",
    title: TITLE,
    author: "firstmate",
    priority: 30,
    meta: "first mate",
    body: "<p>I drafted the weekly report and it is ready to send.</p>",
    status: "ready",
    createdAt: Date.now(),
    actions: [
      { id: "later", label: "Save for later", variant: "secondary" },
      { id: "go", label: "Approve", variant: "primary", default: true },
    ],
  });
  db.close();

  const first = await launchApp({ userDataDir });
  try {
    const { app, page } = first;
    await expect(shownCard(page, TITLE)).toBeVisible();
    await standInSpeech(page);

    await test.step("⌥⌘R reads the shown card, and again stops it", async () => {
      await expect(speaker(page)).toHaveAttribute("aria-label", m.cardReadAloud());
      await pressWindowKey(app, "R", ["alt", "meta"]);
      await expect.poll(() => spoken(page)).toEqual([TITLE]);
      await expect(strip(page)).toBeVisible();
      await expect(speaker(page)).toHaveAttribute("aria-label", m.cardReadAloudStop());
      await pressWindowKey(app, "R", ["alt", "meta"]);
      await expect(strip(page)).toHaveCount(0);
      await expect(speaker(page)).toHaveAttribute("aria-label", m.cardReadAloud());
    });

    await test.step("turned off in Appearance, the card has no speaker and the key is refused", async () => {
      await openAppearance(page);
      await expect(readSwitch(page)).toBeChecked();
      await pressKey(readSwitch(page), "Space");
      await expect(readSwitch(page)).not.toBeChecked();
      await expect
        .poll(() =>
          page.evaluate(
            async () => (await window.infinitary.settings.getAppearance()).readCardsAloud,
          ),
        )
        .toBe(false);
      await leaveSettings(page);
      await expect(shownCard(page, TITLE)).toBeVisible();
      await expect(speaker(page)).toHaveCount(0);
      // The window takes its keys in order, so once ⌘K's search shows, the refused ⌥⌘R before it has done nothing.
      await pressWindowKey(app, "R", ["alt", "meta"]);
      await pressWindowKey(app, "k", ["meta"]);
      // Search lists a command that cannot run only for what is typed (CommandSearch's `offered`).
      await commandSearch(page).field.fill(m.commandCardsReadAloud());
      await expect(commandSearch(page).row("cards.read-aloud")).toContainText(
        m.refuseReadCardsAloudIsOff(),
      );
      expect(await spoken(page)).toEqual([TITLE]);
      await expect(strip(page)).toHaveCount(0);
      await page.keyboard.press("Escape");
    });
  } finally {
    await first.close();
  }

  const second = await launchApp({ userDataDir, homeDir: first.homeDir });
  try {
    const { page } = second;
    await test.step("after a restart it is still off, and on again the speaker is back", async () => {
      await expect(shownCard(page, TITLE)).toBeVisible();
      await expect(speaker(page)).toHaveCount(0);
      await openAppearance(page);
      await expect(readSwitch(page)).not.toBeChecked();
      await pressKey(readSwitch(page), "Space");
      await expect(readSwitch(page)).toBeChecked();
      await leaveSettings(page);
      await expect(speaker(page)).toHaveAttribute("aria-label", m.cardReadAloud());
    });
  } finally {
    await second.close();
  }
});
