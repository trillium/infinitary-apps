import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { communicationDir } from "../../src/main/commandServer/commandServerIo";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { promptInput } from "./prompt";
import { pressWindowKey } from "./windowKeys";

/**
 * The Talon door (docs/talon-door.md; FORK-25's approved part talon-door):
 * Talon's command client writes request.json in the command server's folder
 * and presses Command-Shift-F17; the app runs the command in the window and
 * writes response.json. The folder is in a scratch temp folder, and the keys
 * are real window keys, so no Talon is needed.
 */

const hats = (page: Page) => page.locator("[data-hats-overlay] [data-hat]");

/** The hat over a word of the message box, read from where it is drawn. */
async function hatOver(page: Page, word: string): Promise<{ style: string; char: string }> {
  await expect
    .poll(() =>
      page.evaluate(
        (word) =>
          document.querySelector<HTMLElement>(`[data-hats-overlay] [data-hat-word="${word}"]`)
            ?.dataset.hat ?? "",
        word,
      ),
    )
    .not.toBe("");
  const found = await page.evaluate(
    (word) =>
      document.querySelector<HTMLElement>(`[data-hats-overlay] [data-hat-word="${word}"]`)?.dataset
        .hat ?? "",
    word,
  );
  const split = found.lastIndexOf("-");
  return { style: found.slice(0, split), char: found.slice(split + 1) };
}

test("Talon's command client takes a word by its hat, hides the hats and is refused what it may not do", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-talon-door-");
  const temp = scratchDir("infinitary-talon-door-tmp-");
  const folder = communicationDir({ TMPDIR: temp });
  const { app, page, close } = await launchApp({
    userDataDir,
    withMockProvider: true,
    hats: true,
    env: { TMPDIR: temp },
  });
  let sent = 0;
  /** Writes one request as Talon's client does, presses the key, and reads the answer it leaves. */
  async function ask(commandId: string, args: unknown[]): Promise<Record<string, unknown>> {
    const uuid = `00000000-0000-4000-8000-${String(++sent).padStart(12, "0")}`;
    const response = join(folder, "response.json");
    rmSync(response, { force: true });
    mkdirSync(folder, { recursive: true, mode: 0o770 });
    writeFileSync(
      join(folder, "request.json"),
      JSON.stringify({ uuid, commandId, args, returnCommandOutput: false, waitForFinish: true }),
    );
    await pressWindowKey(app, "F17", ["meta", "shift"]);
    await expect
      .poll(() => existsSync(response) && readFileSync(response, "utf8").endsWith("\n"), {
        timeout: 20_000,
      })
      .toBe(true);
    const answer = JSON.parse(readFileSync(response, "utf8")) as Record<string, unknown>;
    expect(answer.uuid).toBe(uuid);
    return answer;
  }
  try {
    await promptInput(page).fill("alpha beta gamma");
    await expect.poll(() => hats(page).count()).toBeGreaterThan(0);
    const beta = await hatOver(page, "beta");

    await test.step("take on a hat selects its word in the message box", async () => {
      const answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "take beta",
          usePrePhraseSnapshot: false,
          action: {
            name: "setSelection",
            target: {
              type: "primitive",
              mark: { type: "decoratedSymbol", symbolColor: beta.style, character: beta.char },
            },
          },
        },
      ]);
      expect(answer.error).toBeNull();
      await expect
        .poll(() =>
          promptInput(page).evaluate((field) => {
            const input = field as HTMLTextAreaElement;
            return input.value.slice(input.selectionStart, input.selectionEnd);
          }),
        )
        .toBe("beta");
    });

    await test.step("a command the app does not answer is refused by its id", async () => {
      const answer = await ask("workbench.action.quickOpen", []);
      expect(answer.error).toBe("Infinitary does not answer workbench.action.quickOpen");
    });

    await test.step("toggleDecorations false hides the hats and true shows them again", async () => {
      expect((await ask("cursorless.toggleDecorations", [false])).error).toBeNull();
      await expect.poll(() => hats(page).count()).toBe(0);
      expect((await ask("cursorless.toggleDecorations", [true])).error).toBeNull();
      await expect.poll(() => hats(page).count()).toBeGreaterThan(0);
    });
  } finally {
    await close();
  }
});
