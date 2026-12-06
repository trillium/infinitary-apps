import { isHeldEntry, listRests, shownEntry } from "./stack";
import type { ShellState } from "./store";

/**
 * What a window shows in front, one kind per kind of stack entry. `tab` names
 * a task's tab as the window calls it: `info`, `cards`, `activity`,
 * `browser` or `crewmate`.
 */
export type FrontShows =
  | { kind: "card"; cardId: string; lifecycleId?: string; offerId?: string }
  | { kind: "past-card"; cardId: string }
  | { kind: "task"; taskId: string; tab: string }
  | { kind: "conversation" }
  | { kind: "panel"; panel: string; cardId?: string }
  | { kind: "nothing" };

/**
 * What this window shows: the stack's shown entry, told apart the way the
 * stack tells its entries apart. Settings and a resting list show no entry.
 * The window title reads it (docs/keyboard.md, "The window title for other
 * programs").
 */
export function frontShows(
  state: Pick<ShellState, "view" | "cards" | "cardIndex" | "heldBackCardIds" | "records"> & {
    cardView: ShellState["cardView"];
    listOpen?: boolean;
  },
): FrontShows {
  if (state.view !== "home" || listRests(state)) return { kind: "nothing" };
  const entry = shownEntry(state);
  if (!entry) return { kind: "nothing" };
  if (entry.panelCard)
    return { kind: "panel", panel: entry.panelCard.panel, cardId: entry.panelCard.id };
  if (entry.conversation) return { kind: "conversation" };
  if (entry.pastCardId) return { kind: "past-card", cardId: entry.pastCardId };
  if (entry.recordTaskId)
    return { kind: "task", taskId: entry.recordTaskId, tab: entry.recordView ?? "info" };
  if (entry.browserTaskId) return { kind: "task", taskId: entry.browserTaskId, tab: "browser" };
  if (entry.crewmateTaskId) return { kind: "task", taskId: entry.crewmateTaskId, tab: "crewmate" };
  if (isHeldEntry(entry)) return { kind: "nothing" };
  return {
    kind: "card",
    cardId: entry.id,
    ...(entry.lifecycleId ? { lifecycleId: entry.lifecycleId } : {}),
    ...(entry.offerId ? { offerId: entry.offerId } : {}),
  };
}
