import { expect, test } from "@playwright/test";
import { type LaunchedApp, launchApp } from "./launch";
import { readInMain } from "./mainProcess";
import { readSavedData } from "./savedData";
import { boardEntry } from "./taskBoard";
import { commandSearch, pressWindowKey, runFromSearch } from "./windowKeys";

/**
 * Zen mode (docs/renderer.md, "Zen mode"), FORK-905's approved plan part 1: the captain asked for
 * a mode that takes the whole screen and cuts wasted space.
 *
 * - Promised result: the Zen command (⌥⇧⌘Z, command search, the top bar's button) takes this
 *   computer's window to the whole screen with the top bar hidden and the side panels folded; the
 *   top bar returns while the pointer rests on the top edge; the window leaves Zen by the same
 *   command or button, and by the system's own way out of full screen; a window left in Zen opens
 *   in it again; and Settings' Zen mode switch, turned off, leaves Zen and removes the button, the
 *   key's effect and the command's words.
 * - Data: a fresh profile.
 * - Completion signal: the main process's own read of the window's full screen, the page's
 *   `data-zen` marks, and the saved `zen-mode` and `zen-mode-offered` rows.
 * - Platform prerequisites: the window's own full screen, a Mac's simple full screen there and
 *   the system's full screen elsewhere, read by the main process.
 * - Shared resources: the real display; the window takes the whole of it while in Zen.
 */

const inFullScreen = (launched: LaunchedApp) =>
  readInMain(() =>
    launched.app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (!win) throw new Error("App window missing");
      return process.platform === "darwin" ? win.isSimpleFullScreen() : win.isFullScreen();
    }),
  );

const savedRows = (userDataDir: string) =>
  readSavedData(userDataDir, (db) =>
    Object.fromEntries(
      (
        db
          .prepare("SELECT key, value FROM settings WHERE key IN ('zen-mode', 'zen-mode-offered')")
          .all() as { key: string; value: string }[]
      ).map((row) => [row.key, JSON.parse(row.value)]),
    ),
  );

const zenMarked = (launched: LaunchedApp) =>
  launched.page.evaluate(() => document.documentElement.hasAttribute("data-zen"));

test("Zen mode takes the whole screen by key, by words and by button, and is left as it was found", async () => {
  let launched = await launchApp({ withMockProvider: true });
  const { userDataDir, homeDir } = launched;
  try {
    const { app, page } = launched;
    await expect.poll(() => inFullScreen(launched)).toBe(false);
    expect(await savedRows(userDataDir)).toEqual({});

    // The key takes the screen, hides the top bar and folds the side panels.
    await pressWindowKey(app, "z", ["meta", "alt", "shift"]);
    await expect.poll(() => inFullScreen(launched)).toBe(true);
    await expect.poll(() => zenMarked(launched)).toBe(true);
    await expect(page.locator("[data-topbar]")).toBeHidden();
    await expect.poll(() => savedRows(userDataDir)).toEqual({ "zen-mode": true });

    // The captain's answers: Escape never leaves Zen, and a side panel's own key still opens it.
    await page.keyboard.press("Escape");
    expect(await zenMarked(launched)).toBe(true);
    expect(await inFullScreen(launched)).toBe(true);
    await pressWindowKey(app, "b", ["meta"]);
    await expect(boardEntry(page)).toBeVisible();
    expect(await zenMarked(launched)).toBe(true);
    await pressWindowKey(app, "b", ["meta"]);

    // A pointer resting on the top edge brings the top bar back, with the button to leave.
    await page.mouse.move(400, 1);
    await expect(page.locator("[data-topbar]")).toBeVisible();
    const leave = page.locator("[data-zen-button]");
    await expect(leave).toHaveAttribute("aria-pressed", "true");
    await leave.click();
    await expect.poll(() => inFullScreen(launched)).toBe(false);
    await expect.poll(() => zenMarked(launched)).toBe(false);
    await expect(page.locator("[data-topbar]")).toBeVisible();
    await expect.poll(() => savedRows(userDataDir)).toEqual({});

    // Command search lists it by name; running it takes the screen again.
    await runFromSearch(app, page, "window.zen");
    await expect.poll(() => inFullScreen(launched)).toBe(true);
    await runFromSearch(app, page, "window.zen");
    await expect.poll(() => inFullScreen(launched)).toBe(false);

    // A window left in Zen opens in Zen again.
    await pressWindowKey(app, "z", ["meta", "alt", "shift"]);
    await expect.poll(() => inFullScreen(launched)).toBe(true);
    await launched.close();
    launched = await launchApp({ withMockProvider: true, userDataDir, homeDir });
    await expect.poll(() => inFullScreen(launched)).toBe(true);
    await expect.poll(() => zenMarked(launched)).toBe(true);
    await pressWindowKey(launched.app, "z", ["meta", "alt", "shift"]);
    await expect.poll(() => inFullScreen(launched)).toBe(false);
  } finally {
    await launched.close();
  }
});

test("Zen mode's switch, turned off, leaves Zen and takes away its button, key and words", async () => {
  const launched = await launchApp({ withMockProvider: true });
  try {
    const { app, page, userDataDir } = launched;
    const button = page.getByRole("button", { name: "Zen mode", exact: true });
    await expect(button).toBeVisible();
    await button.click();
    await expect.poll(() => zenMarked(launched)).toBe(true);
    await page.mouse.move(400, 1);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Appearance", exact: true }).click();
    const zenSwitch = page.getByRole("switch", { name: "Zen mode", exact: true });
    await expect(zenSwitch).toBeChecked();
    await zenSwitch.click();
    await expect(zenSwitch).not.toBeChecked();
    await expect.poll(() => zenMarked(launched)).toBe(false);
    await expect.poll(() => savedRows(userDataDir)).toEqual({ "zen-mode-offered": false });
    await expect.poll(() => inFullScreen(launched)).toBe(false);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
    await expect(button).toHaveCount(0);
    await pressWindowKey(app, "z", ["meta", "alt", "shift"]);
    // Keys reach the page in order: command search opening shows the Zen key was handled before it,
    // and it lists no Zen command while the switch is off.
    const search = commandSearch(page);
    await pressWindowKey(app, "k", ["meta"]);
    await expect(search.dialog).toBeVisible();
    await expect(search.rows.first()).toBeVisible();
    await expect(search.row("window.zen")).toHaveCount(0);
    await search.field.fill("distraction");
    await expect(search.row("window.zen")).toHaveCount(0);
    // The Settings row keeps its place, so typing "zen" may list the setting, never the command.
    await search.field.fill("zen");
    await expect(search.row("window.zen")).toHaveCount(0);
    await page.keyboard.press("Escape");
    expect(await zenMarked(launched)).toBe(false);
    expect(await inFullScreen(launched)).toBe(false);

    // On again brings the button back and removes its row.
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Appearance", exact: true }).click();
    await zenSwitch.click();
    await expect.poll(() => savedRows(userDataDir)).toEqual({});
    await page.keyboard.press("Escape");
    await expect(button).toBeVisible();
  } finally {
    await launched.close();
  }
});
