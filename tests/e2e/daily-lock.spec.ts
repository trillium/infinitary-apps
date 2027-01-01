import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { communicationDir } from "../../src/main/commandServer/commandServerIo";
import { DAILY_LOCK_ANSWERS } from "../../src/shared/dailyLock";
import { dailyLockLines } from "../../src/shared/dailyLockActions";
import { chromiumLaunchOptions } from "../helpers/browserChromiumTemp";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { MOCK_PANEL_ID, MOCK_PANEL_REPORT, MOCK_PANEL_TITLE } from "./crewScripts";
import { launchApp } from "./launch";
import { promptInput } from "./prompt";
import { providerMessages } from "./providerRequest";
import { newestFeedLine } from "./rails";
import { PERSONAL_PANEL_PROMPT_MARKER, personalPanels } from "./scenarios/personalPanels";
import { asScripted } from "./scriptedView";
import { linkOf } from "./webViewLink";
import { pressWindowKey } from "./windowKeys";

/**
 * FORK-1661, the captain's "I want to be locked out of infintary until i confrin i ahve done my
 * 3 minute money visualization every day" (docs/daily-lock.md): the window opens covered, only
 * the confirmation acts, and one press or the Talon word opens it.
 */

test("the daily lock covers the window at launch and Return alone opens it", async () => {
  const { app, page, close } = await launchApp({ withMockProvider: true, dailyLock: true });
  try {
    const cover = page.locator("[data-daily-lock]");
    const topbar = page.locator("[data-topbar]");
    await expect(cover.getByRole("button", { name: m.dailyLockConfirm() })).toBeFocused();
    await expect(cover).toContainText(m.dailyLockTitle());
    await expect(topbar).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("locked.png") });

    // The switch turned off takes the cover down, and turned on brings it back: today is still unconfirmed.
    await page.evaluate(() => window.infinitary.dailyLock.set(false));
    await expect(cover).toHaveCount(0);
    await page.evaluate(() => window.infinitary.dailyLock.set(true));
    await expect(cover.getByRole("button", { name: m.dailyLockConfirm() })).toBeFocused();

    // Command search and Settings, by their keys, stay shut under the cover.
    await pressWindowKey(app, "K", ["meta"]);
    await pressWindowKey(app, ",", ["meta"]);
    await page.keyboard.press("Escape");
    await expect(cover).toBeVisible();
    await expect(page.locator("[data-command-search], [data-settings-nav]")).toHaveCount(0);

    await page.keyboard.press("Enter");
    await expect(cover).toHaveCount(0);
    await expect(topbar).toBeVisible();
    const { day } = await page.evaluate(() => window.infinitary.dailyLock.get());
    await expect(newestFeedLine(page)).toContainText(
      dailyLockLines["daily-lock-confirm"].done({ day }),
    );
    await page.screenshot({ path: test.info().outputPath("opened.png") });
  } finally {
    await close();
  }
});

for (const hats of [false, true])
  test(`Talon's word opens the lock with Cursorless ${hats ? "on" : "off"}, and is refused in words when none shows`, async () => {
    // The command server's folder lives in the temp folder the app is started with.
    const temp = scratchDir("infinitary-daily-lock-tmp-");
    const folder = communicationDir({ TMPDIR: temp });
    const { app, page, close } = await launchApp({
      withMockProvider: true,
      dailyLock: true,
      hats,
      env: { TMPDIR: temp },
    });
    let sent = 0;
    async function say(): Promise<unknown> {
      const uuid = `00000000-0000-4000-8000-${String(++sent).padStart(12, "0")}`;
      const response = join(folder, "response.json");
      rmSync(response, { force: true });
      writeFileSync(
        join(folder, "request.json"),
        JSON.stringify({ uuid, commandId: "infinitary.confirmDailyLock", args: [] }),
      );
      await pressWindowKey(app, "F17", ["meta", "shift"]);
      await expect
        .poll(() => existsSync(response) && readFileSync(response, "utf8").endsWith("\n"), {
          timeout: 20_000,
        })
        .toBe(true);
      return (JSON.parse(readFileSync(response, "utf8")) as { error: unknown }).error;
    }
    try {
      const cover = page.locator("[data-daily-lock]");
      await expect(cover).toBeVisible();
      await expect.poll(() => existsSync(folder), { timeout: 30_000 }).toBe(true);
      expect(await say()).toBeNull();
      await expect(cover).toHaveCount(0);
      expect(await say()).toBe(DAILY_LOCK_ANSWERS.none);
    } finally {
      await close();
    }
  });

test("a crewmate photographs and places a panel while the lock shows", async () => {
  test.setTimeout(300_000);
  const { page, mockProvider, close } = await launchApp({
    withMockProvider: true,
    scenarios: [personalPanels],
    dailyLock: true,
  });
  try {
    const cover = page.locator("[data-daily-lock]");
    await page.evaluate(() => window.infinitary.dailyLock.set(false));
    const input = promptInput(page);
    await input.fill(`${PERSONAL_PANEL_PROMPT_MARKER} ${MOCK_PANEL_TITLE}`);
    await input.press("Enter");
    // Locked again before the crewmate has built anything: all its panel work runs under the cover.
    await page.evaluate(() => window.infinitary.dailyLock.set(true));
    await expect(cover).toBeVisible();
    const captures = () =>
      (mockProvider?.requestBodies() ?? [])
        .map((body) =>
          providerMessages(asScripted(body))
            .filter((message) => message.role === "tool")
            .map((message) => message.text)
            .filter((text) => text.startsWith(`Captured "${MOCK_PANEL_ID}"`)),
        )
        .reduce((most, each) => (each.length > most.length ? each : most), []);
    await expect
      .poll(() => mockProvider?.requestBodies().some((body) => body.includes(MOCK_PANEL_REPORT)), {
        timeout: 180_000,
      })
      .toBe(true);
    const [draft, placed] = captures();
    expect(draft).toContain("drawn out of sight");
    expect(placed).toContain("docked on the captain's rail");
    await expect(cover).toBeVisible();

    await page.keyboard.press("Enter");
    await expect(cover).toHaveCount(0);
    await expect(page.locator(`[data-rail] [data-side-panel="${MOCK_PANEL_ID}"]`)).toBeVisible();
  } finally {
    await close();
  }
});

test("a press in a browser on the web view opens the window with it", async () => {
  const port = await claimedPort();
  const launched = await launchApp({
    withMockProvider: true,
    dailyLock: true,
    env: {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "full",
    },
  });
  const browser = await chromium.launch(chromiumLaunchOptions({}));
  try {
    const cover = launched.page.locator("[data-daily-lock]");
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(await linkOf(launched, port));
    const confirm = page.getByRole("button", { name: m.dailyLockConfirm() });
    await expect(confirm).toBeVisible({ timeout: 30_000 });
    await expect(cover).toBeVisible();
    await confirm.click();
    await expect(page.locator("[data-daily-lock]")).toHaveCount(0);
    await expect(cover).toHaveCount(0);
  } finally {
    await browser.close();
    await launched.close();
  }
});
