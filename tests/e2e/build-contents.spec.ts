import { expect, type Page, test } from "@playwright/test";
import type { BuildContents } from "../../src/shared/buildContents";
import { launchApp } from "./launch";
import { settingRow, settingsSection } from "./settings";
import { pressKey } from "./windowKeys";

/**
 * The fork's owner asked that each fork build be named by its upstream version and the build's
 * date and time, and carry a plain-words list of the features and tasks that landed in it
 * (docs/alpha.md, "Fork versions"). An installed build reads both from its own bundle: Settings
 * shows its name and its list, and the list's switch is kept across a restart.
 */

const VERSION = "0.8.19+20261218.1430";
const CONTENTS: BuildContents = [
  {
    id: "fleet-upgrade",
    title: "One script upgrades every computer in the fleet",
    kind: "feature",
    landed: "2026-12-17",
  },
  {
    id: "devices-keep-sharing",
    title: "Devices keep sharing the first mate after a sleep",
    kind: "fix",
    landed: "2026-12-11",
  },
];

async function openGeneral(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "General", exact: true }).click();
  await expect(settingsSection(page, "general")).toBeVisible();
}

const changes = (page: Page) => settingRow(page, "build-contents").locator("[data-build-change]");
const control = (page: Page) => settingRow(page, "build-contents").getByRole("switch");

test("an installed build shows its name and what landed in it, and keeps the list hidden across a restart", async () => {
  const build = { packaged: true, version: VERSION, contents: CONTENTS };
  const first = await launchApp(build);
  try {
    const { page } = first;
    await openGeneral(page);
    await expect(settingRow(page, "version")).toContainText(VERSION);
    await expect(changes(page)).toHaveText([
      /One script upgrades every computer in the fleet · feature\s*Dec 17, 2026/,
      /Devices keep sharing the first mate after a sleep · fix\s*Dec 11, 2026/,
    ]);
    await expect(control(page)).toBeChecked();
    await pressKey(control(page), "Space");
    await expect(control(page)).not.toBeChecked();
    await expect(changes(page)).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(async () => (await window.infinitary.settings.getAppearance()).buildContents),
      )
      .toBe(false);
  } finally {
    await first.close();
  }

  const second = await launchApp({
    ...build,
    userDataDir: first.userDataDir,
    homeDir: first.homeDir,
  });
  try {
    const { page } = second;
    await openGeneral(page);
    await expect(control(page)).not.toBeChecked();
    await expect(changes(page)).toHaveCount(0);
    await pressKey(control(page), "Space");
    await expect(changes(page)).toHaveCount(CONTENTS.length);
  } finally {
    await second.close();
  }
});
