/**
 * The page's own buttons and links ignore a click that did not come from a
 * person (`isTrusted`), so a page script cannot press them. A press the door
 * makes for a spoken command is the person's own, so it is let through while it
 * runs; React handles the click inside `click()`, so the mark needs no timer.
 */
let pressing = false;

/** Whether this click is the person's: a real one, or the press the door is making. */
export function personsClick(event: { isTrusted: boolean }): boolean {
  return event.isTrusted || pressing;
}

/**
 * What a person can press or pick: the controls `follow` presses, and in
 * Settings the only words that wear a hat (docs/hats.md, "Where hats are
 * left out"). A label stands for the control it names, as a theme tile does.
 */
export const CONTROLS =
  "a[href], button, [role='button'], [role='link'], [role='tab'], summary, label";

/** What came of pressing the control that holds a word. */
export type PressOutcome = "pressed" | "none" | "unavailable";

/** The link or button a word in `element` sits in, which `follow` presses and Cursorless's "link" spans. */
export function controlAround(element: Element): HTMLElement | null {
  return element.closest<HTMLElement>(CONTROLS);
}

/** Presses the control around `element`; a control that is gone or disabled is not pressed. */
export function pressControlAround(element: Element): PressOutcome {
  const control = controlAround(element);
  if (!control?.isConnected) return "none";
  if (control.matches(":disabled") || control.getAttribute("aria-disabled") === "true")
    return "unavailable";
  pressing = true;
  try {
    control.click();
  } finally {
    pressing = false;
  }
  return "pressed";
}
