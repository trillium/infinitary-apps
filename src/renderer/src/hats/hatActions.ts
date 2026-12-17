import { type HatAction, hatWrites } from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import { copyText } from "../clipboard";
import { editMessageBox } from "../design/core/ComposerField";
import type { PlacedHat } from "./hatAllocator";

/**
 * What a hat action did: a refusal in words, or the mode ends. A copy
 * settles later, so its outcome carries a promise of the notice to show:
 * the words when the clipboard refused the write, otherwise nothing.
 */
export type HatOutcome = { refused: string } | { done: true; copying?: Promise<string | null> };

type Field = HTMLTextAreaElement | HTMLInputElement;

/** The message boxes (`ComposerField`) are the only text the writing actions edit. */
export function isMessageBox(field: Field | null): field is HTMLTextAreaElement {
  return field instanceof HTMLTextAreaElement && field.hasAttribute("data-composer-field");
}

function takeWord(hat: PlacedHat): void {
  const { field, node } = hat.line;
  if (field) {
    field.focus();
    field.setSelectionRange(hat.start, hat.end);
    return;
  }
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.setStart(node, hat.start);
  range.setEnd(node, hat.end);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** The far side of a word a chuck takes with it: one space after it, as Cursorless does. */
function chuckEnd(field: Field, hat: PlacedHat): number {
  return field.value[hat.end] === " " ? hat.end + 1 : hat.end;
}

/** Whether the word is still where the hat was drawn, since the text can change under frozen hats. */
function stillThere(hat: PlacedHat): boolean {
  const { field } = hat.line;
  return field ? field.value.slice(hat.start, hat.end) === hat.word : true;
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
  const { field } = hat.line;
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
        copying: copyText(hat.word).then(
          () => null,
          () => m.hatsCopyFailed(),
        ),
      };
    case "bring": {
      if (!returnTo?.isConnected || !isMessageBox(returnTo)) return { refused: m.hatsNoTextBox() };
      return editMessageBox(returnTo, hat.word) ? { done: true } : { refused: m.hatsNotEditable() };
    }
    case "follow": {
      const control = hat.line.element.closest<HTMLElement>(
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
      field.setSelectionRange(hat.start, action === "chuck" ? chuckEnd(field, hat) : hat.end);
      return editMessageBox(field, "") ? { done: true } : { refused: m.hatsNotEditable() };
    }
  }
}
