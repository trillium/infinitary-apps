import { type HatAction, hatWrites } from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import { copyText } from "../clipboard";
import { controllerOf, giveFocusBack } from "../plugins/frames/frameFocus";
import { markCardWords } from "./cardTake";
import { pressControlAround } from "./doorPress";
import { editAnyBox } from "./fork_editBox";
import { actOnCardLine } from "./frameActs";
import type { PlacedHat } from "./hatAllocator";
import { hatReturnFrame } from "./hatsState";
import { elementAt, pointIn } from "./hatTargets";
import { boxWriteRule } from "./windowEditor";

/**
 * What a hat action did: a refusal in words, or the mode ends. A copy, and
 * any act on a card's page, settles later, so its outcome carries a promise of
 * the notice to show: the words when the clipboard or the page refused, otherwise
 * nothing.
 */
export type HatOutcome = { refused: string } | { done: true; later?: Promise<string | null> };

type Field = HTMLTextAreaElement | HTMLInputElement;

/** The message boxes (`ComposerField`) always take the writing actions; any other text box does under the answer `every-box`. */
export function isMessageBox(field: Field | null): field is HTMLTextAreaElement {
  return field instanceof HTMLTextAreaElement && field.hasAttribute("data-composer-field");
}

/** Whether a writing action may edit this box now (`boxWriteRule`). */
function writableBox(field: Field | null): field is Field {
  return field !== null && boxWriteRule(field) === "yes";
}

/** Puts the cursor in an empty box by its hat: the box takes focus with its caret at its empty spot. */
function takeBox(hat: PlacedHat): void {
  const { field } = hat.line;
  if (!field) return;
  field.focus();
  try {
    field.setSelectionRange(0, 0);
  } catch {
    // An email or number box has no caret to place.
  }
}

/**
 * An empty box's hat names the box itself (docs/hats.md, "Empty boxes"): take,
 * point and follow put the cursor there, copy has no words to copy, and the
 * writing actions have nothing to write over.
 */
function runOnEmptyBox(action: HatAction, hat: PlacedHat): HatOutcome {
  const framed = hat.line.inFrame !== null;
  switch (action) {
    case "take":
    case "point":
    case "follow":
    case "copy":
      if (framed) return { done: true, later: actInFrame("caret", hat, 0) };
      takeBox(hat);
      return { done: true };
    default:
      return { refused: m.hatsEmptyBoxNoWords() };
  }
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
  locked: () => m.hatsNotEditableBox(),
} as const;

/** Acts on a word in a card's page, which edits and selects it itself; the window only names the word (`actOnCardLine`). */
async function actInFrame(
  act: "take" | "follow" | "edit" | "caret",
  hat: PlacedHat,
  to: number,
  text?: string,
  visual = false,
): Promise<string | null> {
  // `visual` is a hat-mode take or point: on a card body's words it starts visual mode when Cursorless uses the card cursor (cardTake.ts), where a copy keeps the page selection.
  const marked = visual ? await markCardWords("visual", hat.line, hat.from, hat.line, to) : null;
  const result =
    marked ??
    (await actOnCardLine(hat.line, {
      act,
      from: hat.from,
      to,
      ...(text === undefined ? {} : { text }),
    }));
  return result === "done" ? null : FRAME_REFUSALS[result]();
}

/** Writes a word into the text box of the card or panel the person was typing in when hat mode began. */
function bringIntoFrame(word: string): Promise<string | null> {
  const frame = hatReturnFrame();
  const controller = frame?.isConnected ? controllerOf(frame) : null;
  if (!frame || !controller) return Promise.resolve(m.hatsNoEditableBox());
  // focusFrame would clear the card's focused box; giveFocusBack has the page refocus the box it last held, caret included.
  giveFocusBack(frame);
  return controller
    .hatsInsert(word)
    .then((result) =>
      result === "done"
        ? null
        : result === "locked"
          ? m.hatsNotEditableBox()
          : m.hatsNoEditableBox(),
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
 * writing actions work in a text box that can be edited, every one but a
 * secret box under `hatWrites` `every-box` (the default) or only a message box
 * under `message-boxes`, and refuse in words anywhere else. `returnTo` is the
 * field that had focus before hat mode; `bring` writes into it by the same
 * rule.
 */
export function runHatAction(
  action: HatAction,
  hat: PlacedHat,
  returnTo: Field | null,
): HatOutcome {
  const { field, inFrame } = hat.line;
  if (hat.line.empty) return runOnEmptyBox(action, hat);
  if (inFrame) return runInFrame(action, hat, returnTo);
  if (hatWrites(action) && !writableBox(field)) return { refused: m.hatsNotEditableBox() };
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
      if (!returnTo?.isConnected || !writableBox(returnTo))
        return { refused: m.hatsNoEditableBox() };
      return editAnyBox(returnTo, hat.word) ? { done: true } : { refused: m.hatsNotEditableBox() };
    }
    case "follow": {
      const word = elementAt(hat.line, hat.from);
      const outcome = word ? pressControlAround(word) : "none";
      if (outcome === "pressed") return { done: true };
      // A word of a text box has no control to press; following it puts the cursor there (BoxEditor.openLink).
      if (outcome === "none" && field?.isConnected) {
        field.focus();
        field.setSelectionRange(hat.start, hat.start);
        return { done: true };
      }
      return { refused: m.hatsNothingToFollow() };
    }
    case "chuck":
    case "change": {
      if (!writableBox(field)) return { refused: m.hatsNotEditableBox() };
      field.focus();
      field.setSelectionRange(
        hat.start,
        action === "chuck" ? chuckEnd(field.value, hat.end) : hat.end,
      );
      return editAnyBox(field, "") ? { done: true } : { refused: m.hatsNotEditableBox() };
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
      return { done: true, later: actInFrame("take", hat, hat.to, undefined, true) };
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
      if (!returnTo?.isConnected || !writableBox(returnTo))
        return { refused: m.hatsNoEditableBox() };
      return editAnyBox(returnTo, hat.word) ? { done: true } : { refused: m.hatsNotEditableBox() };
    case "follow":
      return { done: true, later: actInFrame("follow", hat, hat.to) };
    case "chuck":
    case "change":
      if (where.writable !== 1) return { refused: m.hatsNotEditableBox() };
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
