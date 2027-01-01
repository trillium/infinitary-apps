import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { communicationDir } from "../../src/main/commandServer/commandServerIo";
import { TALON_STATE_FILE } from "../../src/main/commandServer/talonState";
import { CLICK_HAT, CLICK_HAT_REFUSALS } from "../../src/shared/fork_bareHatClick";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody } from "./frames";
import { launchApp } from "./launch";
import { promptInput } from "./prompt";
import { readSavedData } from "./savedData";
import { showCard, shownEntry } from "./stack";
import { hatInside } from "./talonRequest";
import { commandSearch, focusOn, pressWindowKey } from "./windowKeys";

/**
 * FORK-1366's part bare-hat-click (the captain: saying a hat alone clicks what
 * it is on): the request Talon's rule sends, as the app meets it, with real
 * window keys and no Talon. The window presses a button's hat, answers type for
 * a word in plain text and for one in a text box, and refuses with the switch off.
 */
const KEYED_CHOICES = [
  { id: "hold", label: "Hold" },
  { id: "later", label: "Later" },
  { id: "skip", label: "Skip" },
  { id: "wait", label: "Wait", default: true },
];

test("a hat said alone presses the button it is on, types where no control is, and stops with its switch off", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-bare-hat-");
  const temp = scratchDir("infinitary-bare-hat-tmp-");
  const folder = communicationDir({ TMPDIR: temp });
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert({
      id: "card-bare-approve",
      author: "firstmate",
      meta: "firstmate",
      status: "ready",
      createdAt: Date.now(),
      title: "Ready to ship",
      body: `<p>Ship the change?</p><label><input type="radio" name="drink" value="tea"> Tea</label> <label><input type="radio" name="drink" value="coffee"> Coffee</label>`,
      // Approve is a fifth choice, so it keeps its hat while the four keyed choices wear none.
      actions: [{ id: "approve", label: "Approve", variant: "primary" }, ...KEYED_CHOICES],
      priority: 30,
    } as never);
  } finally {
    db.close();
  }
  const { app, page, close } = await launchApp({
    userDataDir,
    withMockProvider: true,
    hats: true,
    env: { TMPDIR: temp },
  });
  let sent = 0;
  async function clickHat(hat: { style: string; char: string }) {
    const uuid = `00000000-0000-4000-8000-${String(++sent).padStart(12, "0")}`;
    const response = join(folder, "response.json");
    rmSync(response, { force: true });
    writeFileSync(
      join(folder, "request.json"),
      JSON.stringify({
        uuid,
        commandId: CLICK_HAT,
        args: [
          {
            target: {
              type: "primitive",
              mark: { type: "decoratedSymbol", symbolColor: hat.style, character: hat.char },
            },
          },
        ],
        returnCommandOutput: true,
        waitForFinish: true,
      }),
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
      returnValue: unknown;
    };
    expect(answer.uuid).toBe(uuid);
    return answer;
  }
  const stateFile = join(folder, TALON_STATE_FILE);
  const told = () =>
    existsSync(stateFile)
      ? (JSON.parse(readFileSync(stateFile, "utf8")) as { bareHatClick: boolean; typing: boolean })
      : null;
  const chosen = () =>
    readSavedData(userDataDir, (db) =>
      db.prepare("SELECT chosen_action FROM cards WHERE id = ?").pluck().get("card-bare-approve"),
    );
  try {
    await expect.poll(() => existsSync(folder), { timeout: 30_000 }).toBe(true);
    await promptInput(page).fill("alpha beta gamma");

    await test.step("the window tells Talon the switch is on, and whether the caret is in a text field", async () => {
      await expect.poll(() => told()?.bareHatClick).toBe(true);
      // The message box just filled holds the caret, and the Talon rule stays off there.
      await expect.poll(() => told()?.typing).toBe(true);
      await focusOn(shownEntry(page).getByRole("button", { name: "Approve" }));
      await expect.poll(() => told()?.typing).toBe(false);
    });

    await test.step("a hat on a word of the message box with the caret in it answers type and moves nothing", async () => {
      await focusOn(promptInput(page));
      await expect.poll(() => told()?.typing).toBe(true);
      const beta = await hatInside(page, promptInput(page), "beta");
      const answer = await clickHat(beta);
      expect(answer.error).toBeNull();
      expect(answer.returnValue).toEqual({ type: beta.char });
      await expect(promptInput(page)).toHaveValue("alpha beta gamma");
    });

    await test.step("with the caret elsewhere, the same hat puts the cursor at its word", async () => {
      await focusOn(shownEntry(page).getByRole("button", { name: "Approve" }));
      await expect.poll(() => told()?.typing).toBe(false);
      const beta = await hatInside(page, promptInput(page), "beta");
      const answer = await clickHat(beta);
      expect(answer.error).toBeNull();
      expect(answer.returnValue).toEqual({ pressed: true });
      await expect
        .poll(() =>
          promptInput(page).evaluate((box) => (box as HTMLTextAreaElement).selectionStart),
        )
        .toBe("alpha ".length);
    });

    await test.step("a hat on a plain word of the card's body answers type and leaves focus where it was", async () => {
      await focusOn(shownEntry(page).getByRole("button", { name: "Hold" }));
      await expect.poll(() => told()?.typing).toBe(false);
      const ship = await hatInside(page, shownEntry(page), "Ship");
      const answer = await clickHat(ship);
      expect(answer.error).toBeNull();
      expect(answer.returnValue).toEqual({ type: ship.char });
      await expect(shownEntry(page).getByRole("button", { name: "Hold" })).toBeFocused();
      await expect.poll(chosen).toBeNull();
    });

    await test.step("a hat on one choice in the card's body picks it, typing stays off, and a second hat in the same card picks the other", async () => {
      const drink = (value: string) =>
        cardBody(page, "Ready to ship").locator(`input[value="${value}"]`);
      const tea = await hatInside(page, shownEntry(page), "Tea");
      const first = await clickHat(tea);
      expect(first.error).toBeNull();
      expect(first.returnValue).toEqual({ pressed: true });
      await expect(drink("tea")).toBeChecked();
      await expect.poll(() => told()?.typing).toBe(false);
      const coffee = await hatInside(page, shownEntry(page), "Coffee");
      const second = await clickHat(coffee);
      expect(second.error).toBeNull();
      expect(second.returnValue).toEqual({ pressed: true });
      await expect(drink("coffee")).toBeChecked();
      await expect(drink("tea")).not.toBeChecked();
    });

    await test.step("a hat on a button's word presses the button", async () => {
      await showCard(page, "Ready to ship");
      // The last step left the caret in the message box, where a hat types its letter.
      await focusOn(shownEntry(page).getByRole("button", { name: "Hold" }));
      await expect.poll(() => told()?.typing).toBe(false);
      const approve = await hatInside(
        page,
        shownEntry(page).getByRole("button", { name: "Approve" }),
        "Approve",
      );
      const answer = await clickHat(approve);
      expect(answer.error).toBeNull();
      expect(answer.returnValue).toEqual({ pressed: true });
      await expect.poll(chosen).toBe("approve");
    });

    await test.step("with the switch off in Settings, Keyboard, Cursorless the window tells Talon and refuses the hat", async () => {
      await pressWindowKey(app, "k", ["meta"]);
      const search = commandSearch(page);
      await search.field.fill("keyboard");
      await pressWindowKey(app, "Enter");
      const row = page.locator('[data-setting="cursorless-bare-hat"]');
      await expect(row.getByRole("switch")).toBeChecked();
      await row.getByRole("switch").click();
      await expect(row.getByRole("switch")).not.toBeChecked();
      await expect.poll(() => told()?.bareHatClick).toBe(false);
      await pressWindowKey(app, "Escape");
      await promptInput(page).fill("alpha beta gamma");
      const beta = await hatInside(page, promptInput(page), "beta");
      const answer = await clickHat(beta);
      expect(answer.error).toBe(CLICK_HAT_REFUSALS.off);
    });
  } finally {
    await close();
  }
});
