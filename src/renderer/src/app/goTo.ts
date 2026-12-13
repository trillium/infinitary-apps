import * as m from "@shared/i18n/messages.generated";
import type { WindowTargetKind } from "@shared/windowRun";
import { pluginHost } from "../plugins/host";
import { railStore } from "../plugins/railStore";
import { boardOnScreen } from "../plugins/reads/appExecutor";
import { cardSearchRefusal, searchableCard } from "./cardSearchRows";
import { commandMatches } from "./commandRows";
import { useShellStore } from "./store";

/**
 * Going to a place by name: a card by its id, a task by its key and a panel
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

/** A task of the board on screen by its key, or by the id the key stands for. */
function taskOf(target: string) {
  return boardOnScreen()?.tasks.find((task) => sameKey(task.key, target) || task.id === target);
}

export function placeRows(kind: PlaceRow["kind"], query: string): PlaceRow[] {
  if (kind === "task") {
    const board = boardOnScreen();
    const projects = new Map((board?.projects ?? []).map((project) => [project.id, project.name]));
    return (board?.tasks ?? []).flatMap((task) => {
      const project = projects.get(task.projectId) ?? "";
      if (!commandMatches(task.title, query, [task.key, project])) return [];
      return [
        {
          kind,
          placeId: task.id,
          label: task.title,
          context: [project, task.key].filter(Boolean).join(" · "),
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
  if (kind === "task") return taskOf(target) ? null : m.refuseNoTasksToGoTo();
  return pluginHost.sidePanels.get(target) ? null : m.refuseNoPanelsToGoTo();
}

/**
 * Whether `target` names a place that exists on this screen at all, apart
 * from whether it may be gone to now: a caller's wrong word is told apart
 * from the screen's own refusal.
 */
export function placeExists(kind: WindowTargetKind, target: string): boolean {
  const s = useShellStore.getState();
  if (kind === "card") return s.cards.some((card) => card.id === target);
  if (kind === "task") return taskOf(target) !== undefined;
  return pluginHost.sidePanels.get(target) !== undefined;
}

/** Goes to the place, home first from Settings; false when nothing was there to go to. */
export function goToPlace(kind: WindowTargetKind, target: string): boolean {
  if (noPlaceWords(kind, target) !== null) return false;
  const s = useShellStore.getState();
  if (kind === "card") {
    if (s.focusCard(target) && s.view !== "home") s.setView("home");
    return true;
  }
  if (kind === "task") {
    const task = taskOf(target);
    if (!task) return false;
    if (s.view !== "home") s.setView("home");
    s.openRecord(task.id);
    return true;
  }
  if (s.view !== "home") s.setView("home");
  railStore.reveal(target);
  railStore.askBodyFocus(target);
  return true;
}
