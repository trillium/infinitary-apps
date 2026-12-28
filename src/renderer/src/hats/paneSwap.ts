import { isPaneId, type PaneGroup, type PaneId } from "@shared/paneShapes";
import { useShellStore } from "../app/store";
import type { HatLine } from "./hatTargets";

/**
 * Which pane holds the plain hats now: null while the card area does, a pane
 * after its shape was said (docs/hats.md, "Pane shapes"). Saying it again, or
 * hats going away, puts the plain hats back in the card area.
 */
let holder: PaneGroup = null;

/** Hat shapes for panes, as the look holds it (Settings, Keyboard, Cursorless). */
export const paneShapesOn = (): boolean => useShellStore.getState().hatsPaneShapes;

export function plainHolder(): PaneGroup {
  return holder;
}

export function setPlainHolder(next: PaneGroup): void {
  holder = next;
}

/** The element a line's words are drawn in: its card page's frame, its text box or its first piece of text. */
export function elementOf(line: HatLine): Element | null {
  return line.inFrame?.frame ?? line.field ?? line.segments[0]?.element ?? null;
}

/** The paired pane a line's words are in, or null for the card area and everything else. */
export function paneOfLine(line: HatLine | undefined): PaneGroup {
  const id = line
    ? elementOf(line)?.closest("[data-side-panel]")?.getAttribute("data-side-panel")
    : null;
  return isPaneId(id) ? id : null;
}

/** Whether a pane is open with its words showing: on the rail, not folded and not collapsed to its header. */
export function paneShown(pane: PaneId): boolean {
  const node = document.querySelector<HTMLElement>(`[data-side-panel="${CSS.escape(pane)}"]`);
  return (
    node !== null &&
    !node.hidden &&
    !node.hasAttribute("data-side-panel-off-rail") &&
    !node.hasAttribute("data-side-panel-folded") &&
    !node.hasAttribute("data-side-panel-collapsed")
  );
}
