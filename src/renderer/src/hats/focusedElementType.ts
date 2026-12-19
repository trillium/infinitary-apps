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

/** The task browser's page while the person holds it: it forwards keys to a page the engine cannot read. */
const BROWSER_PAGE = '[data-browser-input="captain"]';

/**
 * What the Cursorless engine is told the focus is, as VS Code's command server
 * tells it from its key bindings. `textEditor` is a place the engine edits
 * itself, or one with no box to type in. `other` is a place it does not edit
 * (a card's find box, a note, a frame, the task browser's page): the engine
 * then hands a command that would write at the cursor back to Talon as a
 * fallback, which types it there.
 *
 * A password box is `textEditor`: it is no editor of the engine's, and
 * nothing is handed to Talon to type into it. With the setting off the answer
 * is undefined, as before the setting existed. `WindowIde.activeTextEditor`
 * keeps the engine from writing into some other box in either case.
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
  if (focused?.closest?.(BROWSER_PAGE)) return "other";
  return "textEditor";
}
