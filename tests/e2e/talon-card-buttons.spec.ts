import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { communicationDir } from "../../src/main/commandServer/commandServerIo";
import { TALON_STATE_FILE } from "../../src/main/commandServer/talonState";
import { PRESS_CARD_BUTTON_REFUSALS, type TalonState } from "../../src/shared/cardButtonWords";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody } from "./frames";
import { askFirstmate } from "./lastTurn";
import { launchApp } from "./launch";
import { readSavedData } from "./savedData";
import { CARD_WORDS_PROMPT, cardButtonWords } from "./scenarios/cardButtonWords";
import { cardReply, clickInBody, SHOWN_ENTRY } from "./stack";
import { commandSearch, focusOn, pressWindowKey } from "./windowKeys";

/**
 * FORK-1454 (the approved plan's say-card-button-labels): saying a button's
 * label of the card in front presses it. The window writes talon-state.json in
 * the Talon door's folder; the repository's own Talon words read it; a request
 * with the door key presses the button. No Talon is needed: the request is
 * written as Talon's command client writes it, and the key is a real window key.
 */
type Press = { card: string; version: string; button: string };

/** What `talon/infinitary_card_words.py` makes of the file: the words and the press each stands for. */
function spoken(state: TalonState): Record<string, Press> {
  const out = execFileSync(
    "python3",
    [
      "-I",
      "-B",
      "-c",
      `import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("words", sys.argv[1])
words = importlib.util.module_from_spec(spec)
spec.loader.exec_module(words)
print(json.dumps({k: json.loads(v) for k, v in words.card_entries(json.load(sys.stdin)).items()}))`,
      resolve(process.cwd(), "talon/infinitary_card_words.py"),
    ],
    { input: JSON.stringify(state), encoding: "utf8" },
  );
  return JSON.parse(out);
}

test("saying a button's label presses it on the card in front, and nothing else", async () => {
  test.setTimeout(240_000);
  const userDataDir = scratchDir("infinitary-card-fm-words-");
  const temp = scratchDir("infinitary-card-fm-words-tmp-");
  const folder = communicationDir({ TMPDIR: temp });
  const stateFile = join(folder, TALON_STATE_FILE);
  // Cursorless is off here, so the card buttons' switch alone opens the door.
  const { app, page, close } = await launchApp({
    userDataDir,
    withMockProvider: true,
    scenarios: [cardButtonWords],
    env: { TMPDIR: temp },
  });
  const state = (): TalonState | null =>
    existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, "utf8")) as TalonState) : null;
  const labels = () => state()?.buttons.map((button) => button.label) ?? null;
  const chosen = (id: string) =>
    readSavedData(userDataDir, (db) =>
      db.prepare("SELECT chosen_action FROM cards WHERE id = ?").pluck().get(id),
    );
  let sent = 0;
  async function press(args: Press): Promise<string | null> {
    const uuid = `00000000-0000-4000-8000-${String(++sent).padStart(12, "0")}`;
    const response = join(folder, "response.json");
    rmSync(response, { force: true });
    writeFileSync(
      join(folder, "request.json"),
      JSON.stringify({ uuid, commandId: "infinitary.pressCardButton", args: [args] }),
    );
    await pressWindowKey(app, "F17", ["meta", "shift"]);
    await expect
      .poll(() => existsSync(response) && readFileSync(response, "utf8").endsWith("\n"), {
        timeout: 20_000,
      })
      .toBe(true);
    const answer = JSON.parse(readFileSync(response, "utf8")) as {
      uuid: string;
      error: string | null;
    };
    expect(answer.uuid).toBe(uuid);
    return answer.error;
  }
  try {
    let first: Press;
    await test.step("the file says what an approval card's buttons are, for this user alone", async () => {
      await askFirstmate(page, `${CARD_WORDS_PROMPT}approval`);
      // The default waits for the required question, so it has no words yet.
      await expect
        .poll(labels, { timeout: 30_000 })
        .toEqual(["Decline", "Only this time", "Not now", "Chat"]);
      expect(state()).toMatchObject({
        card: "card-fm-words-approval",
        cardButtonWords: true,
      });
      if (process.platform !== "win32") {
        expect(statSync(folder).mode & 0o777).toBe(0o700);
        expect(statSync(stateFile).mode & 0o777).toBe(0o600);
      }
      first = spoken(state() as TalonState)["not now"] as Press;
      expect(first).toMatchObject({ card: "card-fm-words-approval", button: "no" });
    });

    await test.step("a button that is off, another card or a missing button is refused by name", async () => {
      expect(await press({ ...first, button: "task" })).toBe(PRESS_CARD_BUTTON_REFUSALS.disabled);
      expect(await press({ ...first, card: "card-fm-words-note" })).toBe(
        PRESS_CARD_BUTTON_REFUSALS.otherCard,
      );
      expect(await press({ ...first, button: "always" })).toBe(PRESS_CARD_BUTTON_REFUSALS.missing);
      expect(chosen("card-fm-words-approval")).toBeNull();
    });

    await test.step("a press on a card drawn again since is refused", async () => {
      await askFirstmate(page, `${CARD_WORDS_PROMPT}redraw`);
      await expect(cardBody(page, "Connect the calendar").getByText("for this week")).toBeVisible();
      await expect.poll(() => state()?.version).not.toBe(first.version);
      expect(await press(first)).toBe(PRESS_CARD_BUTTON_REFUSALS.changed);
      expect(chosen("card-fm-words-approval")).toBeNull();
    });

    await test.step("answering the question puts the default in the words", async () => {
      await clickInBody(cardBody(page, "Connect the calendar").getByLabel("Work only"));
      await expect.poll(labels).toContain("Allow for this task");
    });

    await test.step("the caret in a field reads as typing", async () => {
      // The caret is still in the card's frame. A field that only loses focus hands the caret back to the
      // message box (docs/keyboard.md, "Where focus lands"), so leaving every field takes another control.
      const button = page.locator(`${SHOWN_ENTRY} button[data-card-action-id="no"]`);
      await focusOn(button);
      await expect.poll(() => state()?.typing).toBe(false);
      await focusOn(cardReply(page).field);
      await expect.poll(() => state()?.typing).toBe(true);
      await focusOn(button);
      await expect.poll(() => state()?.typing).toBe(false);
    });

    await test.step("the words for a label press that button", async () => {
      await expect.poll(() => spoken(state() as TalonState)["not now"]).toBeDefined();
      expect(await press(spoken(state() as TalonState)["not now"] as Press)).toBeNull();
      await expect.poll(() => chosen("card-fm-words-approval")).toBe("no");
    });

    await test.step("a card out of reach is neither told nor pressed", async () => {
      await askFirstmate(page, `${CARD_WORDS_PROMPT}note`);
      await expect.poll(labels, { timeout: 30_000 }).toContain("Got it");
      const gotIt = spoken(state() as TalonState)["got it"] as Press;
      await askFirstmate(page, `${CARD_WORDS_PROMPT}twins`);
      // A second card makes a list to rest in.
      await askFirstmate(page, `${CARD_WORDS_PROMPT}twins`);
      const list = page.locator("[data-card-list-resting]");
      await page.locator('[data-card-view-switch] [data-card-view="list"] button').click();
      await expect(list.getByRole("option")).toHaveCount(2);
      await expect.poll(() => state()?.card).toBeNull();
      expect(await press(gotIt)).toBe(PRESS_CARD_BUTTON_REFUSALS.away);
      // The note's row opens it in front of the list, so which card is in front is no guess.
      await list.getByRole("option").filter({ hasText: "The export is ready" }).click();
      await expect.poll(() => state()?.card).toBe(gotIt.card);
      await pressWindowKey(app, "k", ["meta"]);
      await expect.poll(() => state()?.card).toBeNull();
      expect(await press(gotIt)).toBe(PRESS_CARD_BUTTON_REFUSALS.away);
      await pressWindowKey(app, "Escape");
      await expect.poll(() => state()?.card).toBe(gotIt.card);
      expect(chosen("card-fm-words-note")).toBeNull();
    });

    await test.step("a note's Got it is said the same way", async () => {
      expect(await press(spoken(state() as TalonState)["got it"] as Press)).toBeNull();
      await expect.poll(() => state()?.card).toBe("card-fm-words-twins");
    });

    await test.step("an open dialog holds the card's buttons back", async () => {
      await expect.poll(labels).toContain("Keep it");
      const keep = spoken(state() as TalonState)["keep it"] as Press;
      await clickInBody(cardBody(page, "Two ways to keep it").getByRole("img"));
      await expect(page.locator("[data-picture-viewer]")).toBeVisible();
      await expect.poll(() => state()?.card).toBeNull();
      expect(await press(keep)).toBe(PRESS_CARD_BUTTON_REFUSALS.away);
      await pressWindowKey(app, "Escape");
      await expect(page.locator("[data-picture-viewer]")).toHaveCount(0);
    });

    await test.step("two buttons that read the same are refused by name", async () => {
      await expect.poll(() => state()?.card).toBe("card-fm-words-twins");
      const keep = spoken(state() as TalonState)["keep it"] as Press;
      expect(await press(keep)).toBe(PRESS_CARD_BUTTON_REFUSALS.shared);
      expect(chosen("card-fm-words-twins")).toBeNull();
    });

    const keep = spoken(state() as TalonState)["keep it"] as Press;
    const toggle = (setting: string) =>
      page.locator(`[data-setting="${setting}"]`).getByRole("switch").first();

    await test.step("turned off with Cursorless on, the file holds no buttons and a press is refused", async () => {
      await pressWindowKey(app, "k", ["meta"]);
      await commandSearch(page).field.fill("say card buttons");
      await page.keyboard.press("Enter");
      await expect(toggle("card-button-words")).toBeChecked();
      await toggle("cursorless").click();
      await expect(toggle("cursorless")).toBeChecked();
      await toggle("card-button-words").click();
      await expect(toggle("card-button-words")).not.toBeChecked();
      await expect.poll(() => state()?.cardButtonWords).toBe(false);
      expect(state()?.buttons).toEqual([]);
      expect(await press(keep)).toBe(PRESS_CARD_BUTTON_REFUSALS.off);
    });

    await test.step("with both switches off the file goes", async () => {
      await toggle("cursorless").click();
      await expect.poll(() => existsSync(stateFile)).toBe(false);
    });
  } finally {
    await close();
  }
});
