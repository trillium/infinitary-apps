import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import type { BuildContents } from "../../src/shared/buildContents";
import { scratchDir } from "../helpers/scratchDirs";
import { panelBody } from "./frames";
import { leaveSettings } from "./handoverCards";
import { launchApp } from "./launch";
import { seedPersonalWorkspace } from "./personalFixtures";
import { settingRow, settingsSection } from "./settings";
import { commandSearch, pressKey, pressWindowKey } from "./windowKeys";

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
    await expect(changes(page)).toContainText(CONTENTS.map((change) => change.title));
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

/**
 * The four fork rows a card's show-settings or a command search lands on (src/shared/settingsPlaces.ts):
 * each opens its own section, rings its row and marks it (`data-setting-landed`), reached by the
 * panel's point.openSettings (the same landing as a card's show-settings) and by command search.
 * Upstream's settings-place-coverage rule and d:d-3s8tgh require it; a person finds them this way.
 */
const LANDING_ROWS = [
  {
    section: "appearance",
    item: "send-opens-conversation",
    title: m.settingsAppearanceSendOpensConversation,
  },
  { section: "general", item: "build-contents", title: m.settingsBuildContentsTitle },
  { section: "general", item: "web-view-reach", title: m.settingsGeneralWebViewReach },
  { section: "general", item: "web-view-keyless", title: m.settingsGeneralWebViewKeyless },
] as const;
const POINTER = "settings-pointer";
const POINTER_FIXTURE = join(process.cwd(), "tests", "fixtures", "panel-cards", POINTER);

test("the settings-pointer panel's point and command search each land on the four fork Settings rows", async () => {
  const userDataDir = scratchDir("settings-rows-land-");
  seedPersonalWorkspace(userDataDir, POINTER_FIXTURE, POINTER);
  const launched = await launchApp({
    packaged: true,
    version: VERSION,
    contents: CONTENTS,
    userDataDir,
  });
  try {
    const { app, page } = launched;
    for (const { section, item, title } of LANDING_ROWS) {
      await test.step(`point.openSettings lands on ${item}`, async () => {
        const body = panelBody(page, POINTER);
        await body.locator("[data-pointer-item]").fill(item);
        // Settings folds the panel away behind it and keeps its frame, so the key is a plain press.
        await pressKey(body.locator(`[data-pointer-open="${section}"]`), "Enter");
        await expect(settingRow(page, item)).toHaveAttribute("data-setting-landed", "on");
        await leaveSettings(page);
      });
      await test.step(`command search lands on ${item}`, async () => {
        const search = commandSearch(page);
        await pressWindowKey(app, "k", ["meta"]);
        await search.field.fill(title());
        // A settings row carries no command id; its option is found by its title.
        const option = search.dialog.getByRole("option").filter({ hasText: title() });
        await expect(option).toHaveAttribute("aria-selected", "true");
        await page.keyboard.press("Enter");
        await expect(settingRow(page, item)).toHaveAttribute("data-setting-landed", "on");
        await leaveSettings(page);
      });
    }
  } finally {
    await launched.close();
  }
});
