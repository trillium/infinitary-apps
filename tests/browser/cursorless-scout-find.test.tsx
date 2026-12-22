import * as m from "@shared/i18n/messages.generated";
import type { WindowRunAnswer, WindowRunAsk } from "@shared/windowRun";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { messageBoxLocator } from "./prompt";
import { bodyDrawn, shownEntry, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Intent (FORK-1080, filed from FORK-1078's review): saying scout on a hat is
 * refused in the same words as Find in this card wherever that command is
 * refused, instead of answering Done, so no Find is left open for the next
 * card; where Find runs, scout still opens it with the hat's word (FORK-860's
 * approved part cursor-box-fallback, docs/talon-door.md). The asks come in as
 * Talon's command client sends them through the main process.
 */

const TITLE = "Ready to ship";
const findField = () => document.querySelector<HTMLInputElement>("[data-card-find-field]");

/** The overlay's hat over `word`: its style and character joined by a dash, or empty. */
const drawnHat = (word: string) =>
  document.querySelector<HTMLElement>(`[data-hats-overlay] [data-hat-word="${word}"]`)?.dataset
    .hat ?? "";

/** The hat the overlay drew over `word`, as Cursorless names it. */
function hatOver(word: string) {
  const drawn = drawnHat(word);
  const split = drawn.lastIndexOf("-");
  if (split < 1) throw new Error(`No hat is drawn over ${word}`);
  return {
    type: "primitive",
    mark: {
      type: "decoratedSymbol",
      symbolColor: drawn.slice(0, split),
      character: drawn.slice(split + 1),
    },
  };
}

const scout = (word: string): WindowRunAsk => ({
  kind: "command-server",
  commandId: "cursorless.command",
  args: [
    {
      version: 7,
      spokenForm: `scout ${word}`,
      usePrePhraseSnapshot: false,
      action: { name: "findInDocument", target: hatOver(word) },
    },
  ],
});

test("scout is refused in Find's words with no card shown, leaves no Find for the next card, and opens Find on a card", async () => {
  const home = subscribed(await seededHome({ title: TITLE }));
  const listed = home["inf:cards:list"];
  if (!Array.isArray(listed) || listed.length !== 1) throw new Error("The home reads no card");
  const bridge = fakeBridge(home);
  bridge.answer("inf:keyboard:run-answer", { ok: true });
  // The card coming back is marked seen, as any card that arrives is.
  bridge.answer("inf:cards:seen-update", { ok: true });
  await openSize();
  await openWindow(bridge);
  await bodyDrawn(TITLE);
  await stageAtRest();
  await userEvent.fill(messageBoxLocator(), "alpha beta gamma");
  await expect.poll(() => drawnHat("beta")).not.toBe("");

  let asks = 0;
  const ask = async (request: WindowRunAsk): Promise<WindowRunAnswer> => {
    const id = `ask-${++asks}`;
    bridge.push("inf:keyboard:run-asked", { id, ask: request });
    const answered = () => bridge.requests("inf:keyboard:run-answer").find(([got]) => got === id);
    await expect.poll(answered).toBeDefined();
    return answered()?.[1] as WindowRunAnswer;
  };

  // Section: with no card shown, Find in this card is refused, and scout is refused in its words.
  bridge.push("inf:cards", []);
  await expect.poll(shownEntry).toBeNull();
  const find = await ask({ kind: "run", command: "cards.find" });
  expect(find).toEqual({ ran: false, message: m.refuseNoCardIsShown() });
  expect(await ask(scout("beta"))).toEqual(find);

  // Section: the card that comes up next shows no Find holding the scouted word.
  bridge.push("inf:cards", listed);
  await bodyDrawn(TITLE);
  await stageAtRest();
  expect(findField()).toBeNull();

  // Section: on the card, scout opens Find with the hat's word, focused and
  // selected as ⌘F leaves its words (docs/keyboard.md, "Finding in the shown card").
  const opened = await ask(scout("beta"));
  expect(opened).toMatchObject({ ran: true, message: "Done" });
  await expect.poll(() => findField()?.value).toBe("beta");
  await expect
    .poll(() => {
      const field = findField();
      return [document.activeElement === field, field?.selectionStart, field?.selectionEnd];
    })
    .toEqual([true, 0, "beta".length]);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
