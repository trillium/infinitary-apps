import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { communicationDir } from "../../src/main/commandServer/commandServerIo";
import { scratchDir } from "../helpers/scratchDirs";
import { panelBody } from "./frames";
import { launchApp } from "./launch";
import { panelHeaderButton, shownPanelCard, shownPanelCardBody } from "./panelCards";
import { MAC_ONLY_TAG } from "./tags";
import { talonWordsInHome } from "./talonWordsFixtures";
import { commandSearch, pressWindowKey, runFromSearch } from "./windowKeys";

/**
 * The Cursorless cheatsheet (docs/hats.md, "The cheatsheet"; FORK-907's approved
 * part cheatsheet-panel): "a panel ... that shows what is supported within
 * Infinitary", in Cursorless's own cheatsheet style.
 *
 * - Promised result: the wide cheatsheet card opens by its key ⌃⌥/ (a Mac's), by its command in
 *   command search and by the door request Talon's "cheatsheet" sends, each with
 *   the page's sections and a Find field that narrows them; and after the Cheatsheet panel
 *   switch goes off and back on, the panel is on its rail again within two seconds of
 *   leaving Settings, every time (FORK-1272).
 * - Data: a fresh home with Cursorless on (the launcher's `hats: true`); the
 *   Cheatsheet panel switch is on by default.
 * - Completion signal: the shown card is the panel's `cheatsheet` card and its page
 *   holds the Actions section; after each switch round trip, the panel's own page on
 *   the rail shows its Find field and its Actions list.
 * - Platform prerequisites: none beyond the hermetic launcher.
 * - Shared resources: its own userData and a scratch command-server folder.
 */

const PANEL = "cursorless";
const CARD = "cheatsheet";

type Ctx = {
  app: Awaited<ReturnType<typeof launchApp>>["app"];
  page: Awaited<ReturnType<typeof launchApp>>["page"];
  ask: (commandId: string) => Promise<Record<string, unknown>>;
  folder: string;
  expectPageAndHide: () => Promise<void>;
};

/** Launches a fresh home with the panel on and hands the test its door and its page check. */
async function withCheatsheet(
  run: (ctx: Ctx) => Promise<void>,
  talonWords?: string,
): Promise<void> {
  const userDataDir = scratchDir("infinitary-cheatsheet-");
  const temp = scratchDir("infinitary-cheatsheet-tmp-");
  const folder = communicationDir({ TMPDIR: temp });
  const { app, page, close } = await launchApp({
    userDataDir,
    withMockProvider: true,
    hats: true,
    ...(talonWords !== undefined ? { prepareHome: talonWordsInHome(talonWords) } : {}),
    env: { TMPDIR: temp },
  });
  let sent = 0;
  /** Writes one request as Talon's client does, presses its key and reads the answer. */
  async function ask(commandId: string): Promise<Record<string, unknown>> {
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
  const card = shownPanelCard(page, PANEL, CARD);
  const body = () => shownPanelCardBody(page, PANEL, CARD);
  async function expectPageAndHide(): Promise<void> {
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(body().getByRole("heading", { name: "Actions", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
  }
  try {
    await expect(page.locator(`[data-side-panel="${PANEL}"]`)).toBeAttached({ timeout: 30_000 });
    await expect(panelHeaderButton(page, PANEL, "open")).toBeVisible();
    await run({ app, page, ask, folder, expectPageAndHide });
  } finally {
    await close();
  }
}

// Ctrl takes ⌘'s place on Linux, so a chord a Mac holds ⌃ for has no key there
// (docs/keyboard.md, "Keys on each system"): ⌃⌥/ opens the card on a Mac alone.
test("the cheatsheet opens by its key", { tag: MAC_ONLY_TAG }, async () => {
  test.skip(process.platform !== "darwin", "⌃⌥/ is a Mac's key");
  test.setTimeout(180_000);
  await withCheatsheet(async ({ app, expectPageAndHide }) => {
    await pressWindowKey(app, "/", ["control", "alt"]);
    await expectPageAndHide();
  });
});

test("the cheatsheet opens by command search and by Talon's door request", async () => {
  test.setTimeout(180_000);
  await withCheatsheet(async ({ app, page, ask, folder, expectPageAndHide }) => {
    await test.step("command search opens it by its words", async () => {
      await runFromSearch(app, page, `panel:${PANEL}/open`);
      await expectPageAndHide();
    });

    await test.step("Talon's showCheatsheet request opens it and answers", async () => {
      await expect.poll(() => existsSync(folder), { timeout: 30_000 }).toBe(true);
      const answer = await ask("cursorless.showCheatsheet");
      expect(answer.error).toBeNull();
      await expectPageAndHide();
    });
  });
});

/**
 * Own Talon words (docs/hats.md, "The cheatsheet"; FORK-907 part own-talon-words):
 * the page shows the words of `~/.cursorless/state.json` in the window's own home,
 * and says under its title when it shows Cursorless's instead.
 * Data: the three entries the captain's own file renames, typed from it (character
 * char to car, word sub to word, snippet action snip to snippet), seeded into the launcher's throwaway HOME.
 */
const OWN_STATE = JSON.stringify({
  version: 0,
  spokenForms: [
    { type: "simpleScopeTypeType", id: "character", spokenForms: ["car"] },
    { type: "simpleScopeTypeType", id: "word", spokenForms: ["word"] },
    { type: "action", id: "insertSnippet", spokenForms: ["snippet"] },
  ],
});

test("the page shows the person's own Talon words", async () => {
  test.setTimeout(180_000);
  await withCheatsheet(async ({ app, page }) => {
    await runFromSearch(app, page, `panel:${PANEL}/open`);
    const body = shownPanelCardBody(page, PANEL, CARD);
    await expect(body.getByText("in your own Talon words")).toBeVisible({ timeout: 30_000 });
    await expect(body.getByRole("cell", { name: "“car”" })).toBeVisible();
    await expect(body.getByRole("cell", { name: "“char”" })).toHaveCount(0);
  }, OWN_STATE);
});

test("the page says so when there is no Talon file or it cannot be read", async () => {
  test.setTimeout(240_000);
  for (const [home, said] of [
    [undefined, "no Talon file of your own words yet"],
    ["{ not json", "could not be read"],
  ] as const) {
    await withCheatsheet(async ({ app, page }) => {
      await runFromSearch(app, page, `panel:${PANEL}/open`);
      const body = shownPanelCardBody(page, PANEL, CARD);
      await expect(body.getByText(said)).toBeVisible({ timeout: 30_000 });
      await expect(body.getByRole("cell", { name: "“char”" })).toBeVisible();
    }, home);
  }
});

test("turning the Cheatsheet panel switch off and on puts the panel back on its rail", async () => {
  test.setTimeout(180_000);
  await withCheatsheet(async ({ app, page }) => {
    const section = page.locator(`[data-side-panel="${PANEL}"]`);
    const row = page.locator('[data-setting="cursorless-cheatsheet"]');
    for (let round = 1; round <= 3; round++) {
      await test.step(`round ${round}: off takes the panel away, on brings it back`, async () => {
        await pressWindowKey(app, "k", ["meta"]);
        await commandSearch(page).field.fill("keyboard");
        await pressWindowKey(app, "Enter");
        await expect(row).toBeVisible();
        await row.getByRole("switch").click();
        await expect(row.getByRole("switch")).not.toBeChecked();
        await expect(section).toHaveCount(0);
        await row.getByRole("switch").click();
        await expect(row.getByRole("switch")).toBeChecked();
        await pressWindowKey(app, "Escape");
        await expect(row).toHaveCount(0);
        // The goal's bound: on its rail within two seconds of leaving Settings, its own
        // page drawn, since the rail places it before that page speaks.
        await expect(section).toBeVisible({ timeout: 2_000 });
        const body = panelBody(page, PANEL);
        await expect(body.getByRole("searchbox")).toBeVisible({ timeout: 2_000 });
        await expect(body.getByRole("heading", { name: "Actions", exact: true })).toBeVisible();
      });
    }
  });
});
