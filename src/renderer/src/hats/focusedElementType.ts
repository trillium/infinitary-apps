import type { FocusedElementType } from "../cursorless/lib-common/index";
import { focusIsOther } from "./windowEditor";

/**
 * Focus where the engine has no editor: `focusIsOther`'s places, plus a password
 * box, which the engine never edits either. `WindowIde.activeTextEditor`
 * answers an editor that refuses there, whatever the setting says, so no other
 * box is written meanwhile.
 */
export function beyondTheEngine(focused: Element | null): boolean {
  return focusIsOther(focused);
}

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
 * is undefined, as before the setting existed.
 */
export function focusedElementType(
  focused: Element | null,
  typeAtCursor: boolean,
): FocusedElementType | undefined {
  if (!typeAtCursor) return undefined;
  if (focused instanceof HTMLInputElement && focused.type === "password") return "textEditor";
  return focusIsOther(focused) ? "other" : "textEditor";
}
