import { typingTarget } from "../app/notTypingKeys";
import { frameTyping } from "../app/typingMarkState";

/**
 * Whether the caret is where typed letters go: a text field, a browser page, or
 * a card's or panel's frame that has not said its caret is outside a text
 * field. Talon's rule for a hat said alone is off while it holds
 * (`talon-state.json`'s `typing`), and the door answers type by the same test.
 */
export function caretInTextField(active: Element | null): boolean {
  return (
    active !== null &&
    (typingTarget(active) ||
      (active instanceof HTMLIFrameElement && frameTyping(active) !== false) ||
      active.closest("[data-browser-page]") !== null)
  );
}
