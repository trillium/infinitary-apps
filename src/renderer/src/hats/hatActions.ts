import { type HatAction, hatWrites } from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import type { HatTarget } from "./hatTargets";

/** What a hat action did: a refusal in words, or nothing and the mode ends. */
export type HatOutcome = { refused: string } | { done: true };

type Field = HTMLTextAreaElement | HTMLInputElement;

function takeWord(target: HatTarget): void {
  if (target.field) {
    target.field.focus();
    target.field.setSelectionRange(target.start, target.end);
    return;
  }
  const selection = window.getSelection();
  if (!selection || !target.node) return;
  const range = document.createRange();
  range.setStart(target.node, target.start);
  range.setEnd(target.node, target.end);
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
function chuckEnd(target: HatTarget): number {
  const value = target.field?.value ?? "";
  return value[target.end] === " " ? target.end + 1 : target.end;
}

/**
 * Runs one hat action on a word (docs/hats.md, "What a hat does"). The
 * writing actions work only in a text box, since everything else is read-only
 * text, and refuse in words anywhere else. `returnTo` is the text box that had
 * focus before hat mode, which `bring` writes into.
 */
export function runHatAction(
  action: HatAction,
  target: HatTarget,
  returnTo: Field | null,
): HatOutcome {
  if (hatWrites(action) && !target.field) return { refused: m.hatsReadOnly() };
  switch (action) {
    case "take":
    case "point":
      takeWord(target);
      return { done: true };
    case "copy":
      takeWord(target);
      void navigator.clipboard?.writeText(target.word).catch(() => {});
      return { done: true };
    case "bring": {
      if (!returnTo?.isConnected) return { refused: m.hatsNoTextBox() };
      insertAtCaret(returnTo, target.word);
      return { done: true };
    }
    case "follow": {
      const control = target.element?.closest<HTMLElement>(
        "a[href], button, [role='button'], [role='link'], [role='tab'], summary, label",
      );
      if (!control) return { refused: m.hatsNothingToFollow() };
      control.click();
      return { done: true };
    }
    case "chuck":
    case "change": {
      const field = target.field as Field;
      field.focus();
      field.setSelectionRange(target.start, action === "chuck" ? chuckEnd(target) : target.end);
      if (!document.execCommand("delete"))
        field.setRangeText("", field.selectionStart ?? 0, field.selectionEnd ?? 0, "end");
      return { done: true };
    }
  }
}
