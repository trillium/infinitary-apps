import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { communicationDir } from "../../src/main/commandServer/commandServerIo";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { opened, recordOpens } from "./openedAddresses";
import { MAC_ONLY_TAG } from "./tags";
import { commandSearch, pressWindowKey, runFromSearch } from "./windowKeys";

/**
 * The Cursorless cheatsheet (docs/hats.md, "The cheatsheet"). FORK-1936, the
 * captain's words: "The cursorless panel is not meant to be a panel. It's meant
 * to be an HTML page as per the way that cursorless normally does it ... Full
 * page web page. Accessible served over HTTP".
 *
 * - Promised result: with a Cheatsheet page saved in Settings → Keyboard →
 *   Cursorless, its key ⌃⌥/ (a Mac's), its command in command search and Talon's
 *   `cursorless.showCheatsheet` door request each hand the browser that address,
 *   the door with the Cursorless switch off too; the window has no Cursorless
 *   panel and draws no cheatsheet; with no page saved the door and command search
 *   say where to save one and nothing opens.
 * - Data: a fresh home with Cursorless on (the launcher's `hats: true`) and a page
 *   served on this computer, the address the Settings row takes.
 * - Completion signal: the browser recorder holds the address once per open.
 * - Platform prerequisites: none beyond the hermetic launcher.
 * - Shared resources: its own userData, a scratch command-server folder, and the
 *   system browser replaced by a recorder.
 */

const PAGE = "http://localhost:8799/";

type Ctx = {
  app: Awaited<ReturnType<typeof launchApp>>["app"];
  page: Awaited<ReturnType<typeof launchApp>>["page"];
  launched: Awaited<ReturnType<typeof launchApp>>;
  ask: (commandId: string) => Promise<Record<string, unknown>>;
};

/** Launches a fresh home with Cursorless on, the browser a recorder, and hands the test its door. */
async function withWindow(run: (ctx: Ctx) => Promise<void>): Promise<void> {
  const userDataDir = scratchDir("infinitary-cheatsheet-");
  const temp = scratchDir("infinitary-cheatsheet-tmp-");
  const folder = communicationDir({ TMPDIR: temp });
  const launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    hats: true,
    env: { TMPDIR: temp },
  });
  const { app, page, close } = launched;
  let sent = 0;
  /** Writes one request as Talon's client does, presses its key and reads the answer. */
  async function ask(commandId: string): Promise<Record<string, unknown>> {
    await expect.poll(() => existsSync(folder), { timeout: 30_000 }).toBe(true);
    const uuid = `00000000-0000-4000-8000-${String(++sent).padStart(12, "0")}`;
    const response = join(folder, "response.json");
    rmSync(response, { force: true });
    writeFileSync(
      join(folder, "request.json"),
      JSON.stringify({
        uuid,
        commandId,
        args: [],
        returnCommandOutput: false,
        waitForFinish: true,
      }),
    );
    await pressWindowKey(app, "F17", ["meta", "shift"]);
    await expect
      .poll(() => existsSync(response) && readFileSync(response, "utf8").endsWith("\n"), {
        timeout: 20_000,
      })
      .toBe(true);
    return JSON.parse(readFileSync(response, "utf8")) as Record<string, unknown>;
  }
  try {
    await recordOpens(launched);
    await run({ app, page, launched, ask });
  } finally {
    await close();
  }
}

/** Opens Settings → Keyboard from command search, as a person does. */
async function openKeyboardSettings(ctx: Ctx): Promise<void> {
  await pressWindowKey(ctx.app, "k", ["meta"]);
  await commandSearch(ctx.page).field.fill("keyboard");
  await pressWindowKey(ctx.app, "Enter");
  await expect(ctx.page.locator('[data-setting="cursorless-cheatsheet"]')).toBeVisible();
}

/** Saves the page in the Cheatsheet page row and leaves Settings. */
async function savePage(ctx: Ctx): Promise<void> {
  await openKeyboardSettings(ctx);
  const field = ctx.page.locator('[data-setting="cursorless-cheatsheet"]').getByRole("textbox");
  await field.fill(PAGE);
  await field.press("Enter");
  await expect
    .poll(() => ctx.page.evaluate(() => window.infinitary.settings.getCursorlessCheatsheetPage()))
    .toEqual({ address: PAGE });
  await pressWindowKey(ctx.app, "Escape");
  await expect(ctx.page.locator('[data-setting="cursorless-cheatsheet"]')).toHaveCount(0);
}

// Ctrl takes ⌘'s place on Linux, so a chord a Mac holds ⌃ for has no key there
// (docs/keyboard.md, "Keys on each system"): ⌃⌥/ opens the page on a Mac alone.
test("the cheatsheet page opens in the browser by its key", { tag: MAC_ONLY_TAG }, async () => {
  test.skip(process.platform !== "darwin", "⌃⌥/ is a Mac's key");
  test.setTimeout(180_000);
  await withWindow(async (ctx) => {
    await savePage(ctx);
    await pressWindowKey(ctx.app, "/", ["control", "alt"]);
    await expect.poll(() => opened(ctx.launched)).toEqual([PAGE]);
  });
});

test("the page opens by command search and by Talon's request, with Cursorless off too, and no panel is left", async () => {
  test.setTimeout(240_000);
  await withWindow(async (ctx) => {
    await test.step("the window has no Cursorless panel", async () => {
      await expect(ctx.page.locator('[data-side-panel="now"]')).toBeAttached({ timeout: 30_000 });
      await expect(ctx.page.locator('[data-side-panel="cursorless"]')).toHaveCount(0);
    });

    await savePage(ctx);

    await test.step("command search opens it", async () => {
      await runFromSearch(ctx.app, ctx.page, "hats.cheatsheet");
      await expect.poll(() => opened(ctx.launched)).toEqual([PAGE]);
    });

    await test.step("Talon's showCheatsheet request opens it and answers", async () => {
      const answer = await ctx.ask("cursorless.showCheatsheet");
      expect(answer.error).toBeNull();
      expect(await opened(ctx.launched)).toEqual([PAGE, PAGE]);
    });

    await test.step("with the Cursorless switch off, the request still opens it", async () => {
      await openKeyboardSettings(ctx);
      const cursorless = ctx.page.locator('[data-setting="cursorless"]').getByRole("switch");
      await cursorless.click();
      await expect(cursorless).not.toBeChecked();
      await pressWindowKey(ctx.app, "Escape");
      const answer = await ctx.ask("cursorless.showCheatsheet");
      expect(answer.error).toBeNull();
      expect(await opened(ctx.launched)).toEqual([PAGE, PAGE, PAGE]);
    });
  });
});

test("with no page saved, the request and command search say where to save one", async () => {
  test.setTimeout(180_000);
  await withWindow(async (ctx) => {
    const answer = await ctx.ask("cursorless.showCheatsheet");
    expect(String(answer.error)).toContain(m.refuseCheatsheetPageUnset());

    const search = commandSearch(ctx.page);
    await pressWindowKey(ctx.app, "k", ["meta"]);
    // Search lists a command that cannot run only for what is typed.
    await search.field.fill(m.commandHatsCheatsheet());
    await expect(search.row("hats.cheatsheet").locator("[data-command-refusal]")).toHaveText(
      m.refuseCheatsheetPageUnset(),
    );
    await expect(search.row("panel:cursorless/open")).toHaveCount(0);
    expect(await opened(ctx.launched)).toEqual([]);
  });
});
