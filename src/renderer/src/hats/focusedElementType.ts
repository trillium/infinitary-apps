import type { FocusedElementType } from "../cursorless/lib-common/index";
import { isMessageBox } from "./windowEditor";

/** Input types that hold no typed text, so a word has nowhere to go. */
const NO_TEXT = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/**
 * What the Cursorless engine is told the focus is, as VS Code's command server
 * tells it from its key bindings. `textEditor` is a place the engine edits
 * itself, or a place with no box to type in. `other` is a box it does not edit
 * (a card's find box, a note, a frame): the engine then hands a command that
 * would write at the cursor back to Talon as a fallback, which types it
 * there, and no other box can be written meanwhile.
 *
 * A secret box (a password input) is `textEditor` whatever the setting says:
 * the engine reads and writes none of it, so it keeps refusing, and no word is
 * ever handed to Talon to type into it. With the setting off the answer is
 * undefined, as before this existed.
 */
export function focusedElementType(
  focused: Element | null,
  typeAtCursor: boolean,
): FocusedElementType | undefined {
  if (!typeAtCursor) return undefined;
  if (focused instanceof HTMLIFrameElement) return "other";
  if (focused instanceof HTMLTextAreaElement) return isMessageBox(focused) ? "textEditor" : "other";
  if (focused instanceof HTMLInputElement) {
    if (focused.type === "password" || NO_TEXT.has(focused.type)) return "textEditor";
    return "other";
  }
  return "textEditor";
}
