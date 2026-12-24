import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { communicationDir } from "../../src/main/commandServer/commandServerIo";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { newestFeedLine } from "./rails";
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
    await expect(cover.getByRole("button", { name: "I did it" })).toBeFocused();
    await expect(cover).toContainText("Money visualization first");
    await expect(topbar).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("locked.png") });

    // Command search and Settings, by their keys, stay shut under the cover.
    await pressWindowKey(app, "K", ["meta"]);
    await pressWindowKey(app, ",", ["meta"]);
    await page.keyboard.press("Escape");
    await expect(cover).toBeVisible();
    await expect(page.locator("[data-command-search], [data-settings-nav]")).toHaveCount(0);

    await page.keyboard.press("Enter");
    await expect(cover).toHaveCount(0);
    await expect(topbar).toBeVisible();
    await expect(newestFeedLine(page)).toContainText("Money visualization confirmed for ");
    await page.screenshot({ path: test.info().outputPath("opened.png") });
  } finally {
    await close();
  }
});

test("Talon's word opens the lock with Cursorless off, and is refused in words when none shows", async () => {
  // The command server's folder lives in the temp folder the app is started with.
  const temp = scratchDir("infinitary-daily-lock-tmp-");
  const folder = communicationDir({ TMPDIR: temp });
  const { app, page, close } = await launchApp({
    withMockProvider: true,
    dailyLock: true,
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
    expect(await say()).toBe("No daily lock is showing");
  } finally {
    await close();
  }
});
