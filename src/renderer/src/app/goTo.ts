import * as m from "@shared/i18n/messages.generated";
import type { TaskView } from "@shared/tasks";
import { WINDOW_RUN_WORDS, type WindowTargetKind } from "@shared/windowRun";
import { taskKeyIndex } from "../cards/taskLinks";
import { pluginHost } from "../plugins/host";
import { railStore } from "../plugins/railStore";
import { cardSearchRefusal, searchableCard } from "./cardSearchRows";
import { commandMatches } from "./commandRows";
import { useShellStore } from "./store";

/**
 * Going to a place by name: a card by its id, a task by its key (a picker row by its id) and a panel
 * by its id. Command search's pickers choose one by what a person types;
 * `window run --target` names it outright (docs/keyboard.md, "From outside
 * the window"). Both go through here, so a place is reached one way.
 */

/** One place a picker lists: what it is, the id the window goes to it by, and its words. */
export type PlaceRow = {
  kind: Exclude<WindowTargetKind, "card">;
  placeId: string;
  label: string;
  context: string;
  refusal: string | null;
};

function sameKey(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

const TASK_WAIT_MS = 2_500;

/**
 * The task a key names, found as a task's key link is: the board's rows,
 * else the exact-key read that finds closed work too (`taskKeyIndex`). It
 * waits for those reads, so it answers a run that names a real key.
 */
export async function taskNamed(target: string): Promise<TaskView | undefined> {
  const key = target.trim();
  const stop = taskKeyIndex.watch([key.toUpperCase()]);
  try {
    const found = () =>
      taskKeyIndex.byId(key) ??
      taskKeyIndex.task(key.toUpperCase()) ??
      taskKeyIndex.rows().find((row) => sameKey(row.key, key));
    const until = Date.now() + TASK_WAIT_MS;
    while (!found() && !taskKeyIndex.answered(key.toUpperCase()) && Date.now() < until)
      await new Promise((done) => setTimeout(done, 50));
    return found();
  } finally {
    stop();
  }
}

export function placeRows(kind: PlaceRow["kind"], query: string): PlaceRow[] {
  if (kind === "task") {
    return taskKeyIndex.rows().flatMap((task) => {
      if (!commandMatches(task.title, query, [task.key])) return [];
      return [
        {
          kind,
          placeId: task.id,
          label: task.title,
          context: task.key,
          refusal: null,
        },
      ];
    });
  }
  return pluginHost.sidePanels
    .list()
    .flatMap((panel) =>
      commandMatches(panel.title, query)
        ? [{ kind, placeId: panel.id, label: panel.title, context: "", refusal: null }]
        : [],
    );
}

/** Why a place cannot be gone to, or null when it can. */
export function noPlaceWords(kind: WindowTargetKind, target: string): string | null {
  const s = useShellStore.getState();
  if (kind === "card") {
    const card = s.cards.find((candidate) => candidate.id === target);
    if (!card || !searchableCard(card)) return m.refuseNoCardsAreOpen();
    return cardSearchRefusal(card, s.thisMac);
  }
  if (kind === "task")
    return taskKeyIndex.keyOf(target) ? null : WINDOW_RUN_WORDS.noTarget(kind, target);
  return pluginHost.sidePanels.get(target) ? null : m.refuseNoPanelsToGoTo();
}

/**
 * Whether `target` names a card or panel that exists on this screen at all,
 * apart from whether it may be gone to now: a caller's wrong word is told
 * apart from the screen's own refusal. A task's key is looked up on the
 * board when it is gone to (`taskNamed`), so a task is never asked here.
 */
export function placeExists(kind: "card" | "panel", target: string): boolean {
  if (kind === "card") return useShellStore.getState().cards.some((card) => card.id === target);
  return pluginHost.sidePanels.get(target) !== undefined;
}

/** Goes to the place, home first from Settings; false when nothing was there to go to. */
export function goToPlace(kind: WindowTargetKind, target: string): boolean {
  if (noPlaceWords(kind, target) !== null) return false;
  const s = useShellStore.getState();
  if (kind === "card") {
    if (!s.focusCard(target)) return false;
    if (s.view !== "home") s.setView("home");
    return true;
  }
  if (kind === "task") {
    if (s.view !== "home") s.setView("home");
    s.openRecord(target);
    return true;
  }
  if (s.view !== "home") s.setView("home");
  railStore.reveal(target);
  railStore.askBodyFocus(target);
  return true;
}
