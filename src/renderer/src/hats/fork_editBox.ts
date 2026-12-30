import { editMessageBox } from "../design/core/ComposerField";

type Field = HTMLTextAreaElement | HTMLInputElement;

/**
 * Types `text` at the caret of any text box, or deletes its selection when
 * `text` is empty, through the browser's own edit so undo and the page's input
 * handlers see typing (docs/hats.md, "What a hat does"). A message box keeps its
 * own edit (`editMessageBox`), which its draft and undo follow. False when the
 * box is gone, disabled or read-only. The caller refuses a secret box first.
 */
export function editAnyBox(field: Field, text: string): boolean {
  if (field instanceof HTMLTextAreaElement && field.hasAttribute("data-composer-field"))
    return editMessageBox(field, text);
  if (!field.isConnected || field.disabled || field.readOnly) return false;
  field.focus();
  const before = field.value;
  const start = field.selectionStart ?? before.length;
  const end = field.selectionEnd ?? start;
  // execCommand edits whichever box holds focus, which is this one after the focus above.
  const done =
    document.activeElement === field &&
    (text ? document.execCommand("insertText", false, text) : document.execCommand("delete"));
  if (done && (field.value !== before || (!text && start === end))) return true;
  try {
    field.setRangeText(text, start, end, "end");
  } catch {
    // An email or number box has no selection range to replace.
    field.value = before.slice(0, start) + text + before.slice(end);
  }
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}
