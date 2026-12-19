import { type HatAction, hatWrites } from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import { copyText } from "../clipboard";
import { editMessageBox } from "../design/core/ComposerField";
import { controllerOf, focusFrame } from "../plugins/frames/frameFocus";
import type { PlacedHat } from "./hatAllocator";
import { hatReturnFrame } from "./hatsState";
import { elementAt, pointIn } from "./hatTargets";

/**
 * What a hat action did: a refusal in words, or the mode ends. A copy, and
 * any act on a card's page, settles later, so its outcome carries a promise of
 * the notice to show: the words when the clipboard or the page refused, otherwise
 * nothing.
 */
export type HatOutcome = { refused: string } | { done: true; later?: Promise<string | null> };

type Field = HTMLTextAreaElement | HTMLInputElement;

/** The message boxes (`ComposerField`) are the only text the writing actions edit. */
export function isMessageBox(field: Field | null): field is HTMLTextAreaElement {
  return field instanceof HTMLTextAreaElement && field.hasAttribute("data-composer-field");
}

function takeWord(hat: PlacedHat): void {
  const { field } = hat.line;
  if (field) {
    field.focus();
    field.setSelectionRange(hat.start, hat.end);
    return;
  }
  const selection = window.getSelection();
  const start = pointIn(hat.line, hat.from, "start");
  const end = pointIn(hat.line, hat.to, "end");
  if (!selection || !start || !end) return;
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** What a card's page answers to an act on a hat's word, in the window's own words. */
const FRAME_REFUSALS = {
  moved: () => m.hatsWordMoved(),
  none: () => m.hatsNothingToFollow(),
  locked: () => m.hatsNotEditable(),
} as const;

/**
 * Acts on a word in a card's page, which edits and selects it itself; the
 * window only names the word. The frame gets the window's focus first: its
 * page may focus a box, click a link or move a caret only while its frame
 * holds focus (`focusFrame`).
 */
function actInFrame(
  act: "take" | "follow" | "edit",
  hat: PlacedHat,
  to: number,
  text?: string,
): Promise<string | null> {
  const where = hat.line.inFrame;
  const controller = where ? controllerOf(where.frame) : null;
  if (!where || !controller) return Promise.resolve(m.hatsWordMoved());
  focusFrame(where.frame);
  return controller
    .hatsAct({
      seq: where.seq,
      act,
      line: where.index,
      from: hat.from,
      to,
      word: hat.word,
      ...(text === undefined ? {} : { text }),
    })
    .then((result) =>
      result === "done" ? null : result ? FRAME_REFUSALS[result]() : m.hatsWordMoved(),
    );
}

/** Writes a word into the text box of the card or panel the person was typing in when hat mode began. */
function bringIntoFrame(word: string): Promise<string | null> {
  const frame = hatReturnFrame();
  const controller = frame?.isConnected ? controllerOf(frame) : null;
  if (!frame || !controller) return Promise.resolve(m.hatsNoTextBox());
  // A frame that still holds focus keeps its focused box: focusFrame blurs and refocuses the frame, which clears the box the word goes into.
  if (globalThis.document?.activeElement !== frame) focusFrame(frame);
  return controller
    .hatsInsert(word)
    .then((result) =>
      result === "done" ? null : result === "locked" ? m.hatsNotEditable() : m.hatsNoTextBox(),
    );
}

/** The far side of a word a chuck takes with it: one space after it, as Cursorless does. */
function chuckEnd(text: string, at: number): number {
  return text[at] === " " ? at + 1 : at;
}

/** Whether the word is still where the hat was drawn, since the text can change under frozen hats. */
function stillThere(hat: PlacedHat): boolean {
  const { field, segments } = hat.line;
  if (field) return field.value.slice(hat.start, hat.end) === hat.word;
  return segments.every((one) => {
    if (!one.node.isConnected) return false;
    const from = Math.max(hat.from, one.at);
    const to = Math.min(hat.to, one.at + one.to - one.from);
    if (to <= from) return true;
    const live = one.node.data.slice(one.from + from - one.at, one.from + to - one.at);
    return live.replace(/\n/g, " ") === hat.line.text.slice(from, to);
  });
}

/**
 * Runs one hat action on a word (docs/hats.md, "What a hat does"). The
 * writing actions work only in a message box that can be edited and refuse in
 * words anywhere else. `returnTo` is the field that had focus before hat mode;
 * `bring` writes into it only when it is a message box.
 */
export function runHatAction(
  action: HatAction,
  hat: PlacedHat,
  returnTo: Field | null,
): HatOutcome {
  const { field, inFrame } = hat.line;
  if (inFrame) return runInFrame(action, hat, returnTo);
  if (hatWrites(action) && !isMessageBox(field)) return { refused: m.hatsNotEditable() };
  if (!stillThere(hat)) return { refused: m.hatsWordMoved() };
  switch (action) {
    case "take":
    case "point":
      takeWord(hat);
      return { done: true };
    case "copy":
      takeWord(hat);
      return {
        done: true,
        later: copyText(hat.word).then(
          () => null,
          () => m.hatsCopyFailed(),
        ),
      };
    case "bring": {
      if (hatReturnFrame()) return { done: true, later: bringIntoFrame(hat.word) };
      if (!returnTo?.isConnected || !isMessageBox(returnTo)) return { refused: m.hatsNoTextBox() };
      return editMessageBox(returnTo, hat.word) ? { done: true } : { refused: m.hatsNotEditable() };
    }
    case "follow": {
      const control = elementAt(hat.line, hat.from)?.closest<HTMLElement>(
        "a[href], button, [role='button'], [role='link'], [role='tab'], summary, label",
      );
      if (!control) return { refused: m.hatsNothingToFollow() };
      control.click();
      return { done: true };
    }
    case "chuck":
    case "change": {
      if (!isMessageBox(field)) return { refused: m.hatsNotEditable() };
      field.focus();
      field.setSelectionRange(
        hat.start,
        action === "chuck" ? chuckEnd(field.value, hat.end) : hat.end,
      );
      return editMessageBox(field, "") ? { done: true } : { refused: m.hatsNotEditable() };
    }
  }
}

/** A word in a card's page: its page selects, follows and edits it, and the window copies and brings it. */
function runInFrame(action: HatAction, hat: PlacedHat, returnTo: Field | null): HatOutcome {
  const where = hat.line.inFrame;
  if (!where) return { refused: m.hatsWordMoved() };
  switch (action) {
    case "take":
    case "point":
      return { done: true, later: actInFrame("take", hat, hat.to) };
    case "copy":
      return {
        done: true,
        later: Promise.all([
          actInFrame("take", hat, hat.to),
          copyText(hat.word).then(
            () => null,
            () => m.hatsCopyFailed(),
          ),
        ]).then(([refused, failed]) => refused ?? failed),
      };
    case "bring":
      if (hatReturnFrame()) return { done: true, later: bringIntoFrame(hat.word) };
      if (!returnTo?.isConnected || !isMessageBox(returnTo)) return { refused: m.hatsNoTextBox() };
      return editMessageBox(returnTo, hat.word) ? { done: true } : { refused: m.hatsNotEditable() };
    case "follow":
      return { done: true, later: actInFrame("follow", hat, hat.to) };
    case "chuck":
    case "change":
      if (where.writable !== 1) return { refused: m.hatsNotEditable() };
      return {
        done: true,
        later: actInFrame(
          "edit",
          hat,
          action === "chuck" ? chuckEnd(hat.line.text, hat.to) : hat.to,
          "",
        ),
      };
  }
}
