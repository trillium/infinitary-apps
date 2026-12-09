import { type HatAction, hatWrites } from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import type { PlacedHat } from "./hatAllocator";

/** What a hat action did: a refusal in words, or nothing and the mode ends. */
export type HatOutcome = { refused: string } | { done: true };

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

function insertAtCaret(field: Field, text: string): void {
  field.focus();
  // A native edit, so the field's own input handling, undo and draft see it as typing.
  if (!document.execCommand("insertText", false, text))
    field.setRangeText(text, field.selectionStart ?? 0, field.selectionEnd ?? 0, "end");
}

/** The far side of a word a chuck takes with it: one space after it, as Cursorless does. */
function chuckEnd(field: Field, hat: PlacedHat): number {
  return field.value[hat.end] === " " ? hat.end + 1 : hat.end;
}

/**
 * Runs one hat action on a word (docs/hats.md, "What a hat does"). The
 * writing actions work only in a message box and refuse in words anywhere
 * else. `returnTo` is the text box that had focus before hat mode, which
 * `bring` writes into.
 */
export function runHatAction(
  action: HatAction,
  hat: PlacedHat,
  returnTo: Field | null,
): HatOutcome {
  const { field } = hat.line;
  if (hatWrites(action) && !isMessageBox(field)) return { refused: m.hatsNotEditable() };
  switch (action) {
    case "take":
    case "point":
      takeWord(hat);
      return { done: true };
    case "copy":
      takeWord(hat);
      void navigator.clipboard?.writeText(hat.word).catch(() => {});
      return { done: true };
    case "bring": {
      if (!returnTo?.isConnected) return { refused: m.hatsNoTextBox() };
      insertAtCaret(returnTo, hat.word);
      return { done: true };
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
      if (!field) return { refused: m.hatsNotEditable() };
      field.focus();
      field.setSelectionRange(hat.start, action === "chuck" ? chuckEnd(field, hat) : hat.end);
      if (!document.execCommand("delete"))
        field.setRangeText("", field.selectionStart ?? 0, field.selectionEnd ?? 0, "end");
      return { done: true };
    }
  }
}
