import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ElectronApplication, expect, type Locator, type Page } from "@playwright/test";
import { communicationDir } from "../../src/main/commandServer/commandServerIo";
import { pressWindowKey } from "./windowKeys";

/** A hat as Talon names it: its color and shape, and the letter it sits over. */
export type SpokenHat = { style: string; char: string };

/**
 * The hat drawn over a word inside `within`, a card's page or its title. The
 * overlay draws every hat in the window, so a word is told from the same word
 * elsewhere by where its hat sits. A card that is still opening wears hats on
 * the lines shown so far, and a phrase reads only those: before a scope that
 * runs over several lines, wait for a hat on the last of them.
 */
export async function hatInside(page: Page, within: Locator, word: string): Promise<SpokenHat> {
  let found = "";
  await expect
    .poll(async () => {
      const box = await within.boundingBox();
      if (!box) return "";
      found = await page.evaluate(
        ({ word, box }) => {
          for (const hat of document.querySelectorAll<HTMLElement>(
            "[data-hats-overlay] [data-hat]",
          )) {
            if (hat.dataset.hatWord !== word) continue;
            const at = hat.getBoundingClientRect();
            // A hat sits just above its word, so the first line's hats rise over the top edge.
            if (
              at.left >= box.x &&
              at.right <= box.x + box.width &&
              at.top >= box.y - 12 &&
              at.bottom <= box.y + box.height
            )
              return hat.dataset.hat ?? "";
          }
          return "";
        },
        { word, box },
      );
      return found;
    })
    .not.toBe("");
  const split = found.lastIndexOf("-");
  return { style: found.slice(0, split), char: found.slice(split + 1) };
}

/** A hat's word as Cursorless names it in a target. */
export function markOf(hat: SpokenHat): Record<string, unknown> {
  return {
    type: "primitive",
    mark: { type: "decoratedSymbol", symbolColor: hat.style, character: hat.char },
  };
}

/** The words from one hat's word to another's, both included: "air past bat". */
export function pastOf(anchor: SpokenHat, active: SpokenHat): Record<string, unknown> {
  return {
    type: "range",
    anchor: markOf(anchor),
    active: markOf(active),
    excludeAnchor: false,
    excludeActive: false,
  };
}

/**
 * Talon's command client as the app meets it (docs/talon-door.md): a phrase
 * begins with a touch of the signal file, the request is a file in the app's
 * folder under `temp`, its TMPDIR, and a real window key asks the app to read it.
 */
export function talonClient(app: ElectronApplication, temp: string) {
  const folder = communicationDir({ TMPDIR: temp });
  let sent = 0;
  /** Sends one request as Talon's client does and returns the error of the answer, or null. */
  async function errorOf(commandId: string, args: unknown[]): Promise<string | null> {
    const response = join(folder, "response.json");
    rmSync(response, { force: true });
    writeFileSync(join(folder, "signals", "prePhrase"), "");
    const uuid = `00000000-0000-4000-8000-${String(++sent).padStart(12, "0")}`;
    writeFileSync(
      join(folder, "request.json"),
      JSON.stringify({ uuid, commandId, args, returnCommandOutput: false, waitForFinish: true }),
    );
    await pressWindowKey(app, "F17", ["meta", "shift"]);
    await expect
      .poll(() => existsSync(response) && readFileSync(response, "utf8").endsWith("\n"), {
        timeout: 30_000,
      })
      .toBe(true);
    const answer = JSON.parse(readFileSync(response, "utf8")) as {
      uuid: string;
      error: string | null;
    };
    expect(answer.uuid).toBe(uuid);
    return answer.error;
  }
  /** Says one Cursorless action as one phrase, and returns the error of the answer, or null. */
  function answerTo(action: Record<string, unknown>): Promise<string | null> {
    return errorOf("cursorless.command", [
      { version: 7, spokenForm: "", usePrePhraseSnapshot: true, action },
    ]);
  }
  return {
    /** Returns once the app has made the folder; Talon's client writes nothing before that. */
    async ready(): Promise<void> {
      await expect.poll(() => existsSync(folder), { timeout: 30_000 }).toBe(true);
    },
    /**
     * Hats rank greedily from the cursor, so a take, a card shown, a key or typed words give words new
     * hats a moment later, and a hat read before then can name another word. Talon's recompute
     * answers once the hats are drawn again, as a person reads the hats drawn after the move.
     */
    async hatsDrawnAgain(): Promise<void> {
      expect(await errorOf("cursorless.recomputeDecorations", [])).toBeNull();
    },
    /** Says "take" with a scope around a hat's word and holds that the app answered it with no error. */
    async take(hat: SpokenHat, scopeType: Record<string, unknown>): Promise<void> {
      expect(
        await answerTo({
          name: "setSelection",
          target: { ...markOf(hat), modifiers: [{ type: "containingScope", scopeType }] },
        }),
      ).toBeNull();
    },
    /** Says "copy" on a target and holds that the app answered it with no error. */
    async copy(target: Record<string, unknown>): Promise<void> {
      expect(await answerTo({ name: "copyToClipboard", target })).toBeNull();
    },
  };
}
