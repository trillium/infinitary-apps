import { expect, type Page, test } from "@playwright/test";
import { STARTER_SLOTS } from "../../src/shared/modelSlots";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountAuth, seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { linkInTab } from "./deviceFixtures";
import { type LaunchedApp, launchApp } from "./launch";
import { seedQuotaFixture } from "./quotaFixtures";
import { settingRow } from "./settings";
import { answered, say } from "./windowWords";

/**
 * FORK-737 part 1, the controlling window's half: words typed in a second
 * app that controls the first mate's open the page their button would in
 * that window alone, and the General row for the switch loads and flips
 * there. A joining link asked for in words shows in the window the words
 * came from and nowhere at home; with Your words act like your clicks off, the same
 * words change nothing.
 * Data: the first mate on the mock provider and a second app joined to it as
 * a window, both on this computer with their own data.
 * Completion signal: the window's Devices link panel, the home's panels, the
 * switch's saved value and Activity lines.
 * Prerequisites: Electron and the built renderer; no account or network.
 */
const apps: LaunchedApp[] = [];
test.afterEach(async () => {
  for (const app of apps.splice(0).reverse()) await app.close().catch(() => {});
});

const wordsLines = async (page: Page) =>
  (await page.evaluate(() => window.infinitary.feed.recent()))
    .map((line) => line.text)
    .filter((text) => text.includes("On your words"));

/**
 * Settings shows the Models group, and the decision models' key boxes in it,
 * only once an account's models are in the pool, so the home keeps one
 * account the way the other Settings journeys do.
 */
function seedModelsAccount(userDataDir: string): Record<string, string> {
  const accountId = "acct_openrouter_words";
  seedAccountStore(userDataDir, "openrouter", accountId, { recursive: true, mode: 0o700 });
  seedAccountAuth(
    userDataDir,
    "openrouter",
    accountId,
    { openrouter: { type: "api_key", key: "fake-openrouter-words" } },
    { mode: 0o600 },
  );
  seedAccountRegistry(
    userDataDir,
    [
      {
        id: accountId,
        providerId: "openrouter",
        label: "Personal",
        kind: "api_key",
        createdAt: Date.now(),
        enabled: true,
      },
    ],
    { openrouter: accountId },
    { mode: 0o600 },
  );
  const fixtureDir = seedQuotaFixture(
    scratchDir("infinitary-words-quota-"),
    {
      generatedAt: new Date().toISOString(),
      fetchedAt: Date.now(),
      providers: [
        {
          provider: "openrouter",
          label: "OpenRouter",
          accountId,
          accountLabel: "Personal",
          status: "ok",
          stale: false,
          windows: [],
        },
      ],
    },
    {
      generatedAt: new Date().toISOString(),
      models: Object.keys(STARTER_SLOTS.openrouter ?? {}).map((id) => ({
        provider: "openrouter",
        id,
        label: id,
      })),
    },
  );
  return { INFINITARY_QUOTA_FIXTURE_DIR: fixtureDir };
}

test("words typed in a controlling window open the joining link there alone, and the General switch loads, flips and refuses words there", async () => {
  test.setTimeout(240_000);
  const homeDir = scratchDir("infinitary-words-window-home-");
  const home = await launchApp({
    userDataDir: homeDir,
    withMockProvider: true,
    env: { INFINITARY_DEVICE_NAME: "MacBook Pro", ...seedModelsAccount(homeDir) },
  });
  apps.push(home);
  // The seeded account would otherwise be picked to answer, and it has no endpoint.
  await home.page.evaluate(() =>
    window.infinitary.settings.setFirstmateModel({ provider: "fm-mock", id: "mock-1" }),
  );
  const invite = await home.page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));
  const studio = await launchApp({
    withMockProvider: true,
    env: { INFINITARY_DEVICE_NAME: "Studio" },
  });
  apps.push(studio);
  // Joining starts the window over, so its answer may never return to this page.
  await studio.page.evaluate((link) => {
    void window.infinitary.devices.join(link);
  }, invite.link);
  await expect(studio.page.locator("[data-remote-control]")).toHaveAttribute(
    "data-remote-control",
    "in-reach",
    { timeout: 30_000 },
  );

  await test.step("a joining link asked for in words typed in the window shows there and not at home", async () => {
    await say(studio, "make me a link to add my laptop", {
      action: "device-invite",
      value: {},
      from: "turn",
    });
    await expect(linkInTab(studio.page)).toBeVisible({ timeout: 60_000 });
    await expect(home.page.locator("[data-device-link]")).toHaveCount(0);
    await expect
      .poll(async () => (await wordsLines(home.page)).join("\n"), { timeout: 60_000 })
      .toMatch(/from the window on Studio/);
  });

  await test.step("a decision model's key box opens focused in the window the words came from", async () => {
    await studio.page.keyboard.press("Escape");
    await say(studio, "let me enter the key for the jev model", {
      action: "decision-key",
      value: { model: "jev" },
      from: "turn",
    });
    await answered(home, "let me enter the key for the jev model");
    const key = studio.page.getByRole("dialog").locator("input[type=password]");
    await expect(key).toBeVisible({ timeout: 30_000 });
    await expect(key).toBeFocused();
    await studio.page.keyboard.press("Escape");
  });

  await test.step("the General row for the switch loads in the window and turns off there", async () => {
    const general = studio.page.getByRole("tab", { name: "General", exact: true });
    // The key-box step may have left Settings open.
    if (!(await general.isVisible()))
      await studio.page.getByRole("button", { name: "Settings", exact: true }).click();
    await general.click();
    const row = settingRow(studio.page, "words-act-like-clicks");
    await expect(row).toBeVisible({ timeout: 30_000 });
    const toggle = row.getByRole("switch");
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect
      .poll(() => home.page.evaluate(() => window.infinitary.settings.getWordsAct()))
      .toBe(false);
  });

  await test.step("with the switch off the same words change nothing", async () => {
    const before = (await wordsLines(home.page)).length;
    await studio.page.keyboard.press("Escape");
    await say(studio, "make me another link to add my laptop", {
      action: "device-invite",
      value: {},
      from: "turn",
    });
    // The turn has ended, so a link that was going to open would have by now.
    await answered(home, "make me another link to add my laptop");
    expect(await wordsLines(home.page)).toHaveLength(before);
    await expect(studio.page.locator("[data-device-link]")).toHaveCount(0);
  });

  // FORK-1149: the Project map switch is drawn at the home and in the window that controls it, and the window's press reaches the home.
  await test.step("the Project map row is on at the home and in the window, and the window turns it off and on", async () => {
    await studio.page.keyboard.press("Escape");
    for (const app of [home, studio]) {
      await app.page.getByRole("button", { name: "Settings", exact: true }).click();
      await app.page.getByRole("tab", { name: "General", exact: true }).click();
      await expect(settingRow(app.page, "project-map").getByRole("switch")).toHaveAttribute(
        "aria-checked",
        "true",
        { timeout: 30_000 },
      );
    }
    const toggle = settingRow(studio.page, "project-map").getByRole("switch");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect
      .poll(() => home.page.evaluate(() => window.infinitary.settings.getProjectMap()))
      .toBe(false);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect
      .poll(() => home.page.evaluate(() => window.infinitary.settings.getProjectMap()))
      .toBe(true);
  });
});
