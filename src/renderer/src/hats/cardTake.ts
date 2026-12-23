import { useShellStore } from "../app/store";
import { armCardTake } from "../cards/cardVisual";
import { controllerOf, focusFrame } from "../plugins/frames/frameFocus";
import type { CardActResult } from "./frameActs";
import type { HatLine } from "./hatTargets";

/**
 * Cursorless on the card cursor (docs/hats.md, "Cursorless on the card
 * cursor"): a take, or a pre or post, on the read-only words of the shown
 * card's body starts the body's own visual mode or cursor, so the preset's
 * keys carry on from it instead of the page keeping a selection nothing moves.
 * The window makes its own cursor request first (`armCardTake`); the page
 * checks the words against its read and answers with a draw, no words.
 */

/** Settings → Keyboard → Cursorless → "Cursorless uses the card cursor". */
export function cardCursorOn(): boolean {
  return useShellStore.getState().cursorlessCardCursor;
}

/** The card character a pre or post puts the cursor on: the one at the place, or the last one when the word ends its line. */
export function cursorCharacter(line: HatLine, at: number): number | null {
  const character = at < line.text.length ? at : line.text.length - 1;
  return character >= 0 ? character : null;
}

/**
 * Starts the card body's visual mode on characters `from` of `first` to `to`
 * of `last` (the same line for a take on one), or its cursor on one character
 * for `cursor`. Null when this does not apply, which leaves the act to
 * today's path: the switch is off, a line is a text box's, or the lines are
 * not read-only words of one body page.
 */
export async function markCardWords(
  act: "visual" | "cursor",
  first: HatLine,
  from: number,
  last: HatLine,
  to: number,
): Promise<CardActResult | null> {
  if (!cardCursorOn()) return null;
  const a = first.inFrame;
  const b = last.inFrame;
  if (!a || !b || a.writable !== 0 || b.writable !== 0) return null;
  if (a.frame !== b.frame || a.seq !== b.seq || b.index < a.index) return null;
  const controller = controllerOf(a.frame);
  if (!controller) return null;
  // The page answers only while focus is on its frame; a frame already focused keeps it, since a blur would end a visual selection showing and withdraw the request.
  if (document.activeElement !== a.frame) focusFrame(a.frame);
  const armed = armCardTake(a.frame, act);
  if (!armed) return null;
  const several = first !== last;
  const result = await controller.hatsAct({
    seq: a.seq,
    line: a.index,
    act,
    from,
    to: several ? first.text.length : to,
    word: several ? first.text.slice(from) : first.text.slice(from, to),
    ...(several ? { lineEnd: b.index, endTo: to, endWord: last.text.slice(0, to) } : {}),
    vim: armed.vim,
    page: armed.page,
  });
  return result ?? "moved";
}
