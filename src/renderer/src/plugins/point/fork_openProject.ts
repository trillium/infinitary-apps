import { heldProjectFocus, projectFocus } from "../../app/projectFocus";
import { useShellStore } from "../../app/store";
import { pluginHost, useContributions } from "../host";
import { emitPanelCard } from "../panelCards";
import { railStore } from "../railStore";
import { boardOnScreen } from "../reads/appExecutor";

/**
 * Pointing at a project from the app's own surfaces (docs/fork_project-cards.md):
 * command search's Open <project> rows and the project part of a task key
 * put up the Projects panel's one card for that project, as the panel's own
 * rows do. The surfaces live only while the panel does, which is registered
 * only while the Project cards switch is on (`startGatedPanels`), so with
 * the switch off they open nothing and a task key falls back to its task.
 */

/** The Projects panel's id and its card view (src/panels/fork_projects/manifest.json). */
export const PROJECTS_PANEL = "projects";
const CARD_VIEW = "project";
const CARD_PREFIX = "project:";

/** A project's card id on the stack; it is one card per project, so a second open brings it forward. */
export const projectCardKey = (projectId: string): string => `${CARD_PREFIX}${projectId}`;

export function useProjectsPanelOn(): boolean {
  return useContributions(pluginHost.sidePanels).some(
    (panel) => panel.id === PROJECTS_PANEL && panel.cards?.[CARD_VIEW] !== undefined,
  );
}

/**
 * Puts a project's card at the front of the stack from the home screen, and
 * focuses the window on that project while the card is open
 * (`startProjectCardFocus` lets go on Hide). Answers whether the card was
 * there to put up: the panel is off, or the board does not list the project.
 */
export function openProject(projectId: string): boolean {
  const declared = pluginHost.sidePanels.get(PROJECTS_PANEL)?.cards?.[CARD_VIEW];
  // With the panel off nothing is read: a task key then opens its task as before.
  if (!declared) return false;
  const project = boardOnScreen()?.projects.find((candidate) => candidate.id === projectId);
  const id = projectCardKey(projectId);
  if (!project || id.length > 64) return false;
  const shell = useShellStore.getState();
  if (shell.view !== "home") shell.setView("home");
  try {
    // The card goes up first, so the focus the window had before it is what Hide gives back.
    emitPanelCard(
      PROJECTS_PANEL,
      {
        id,
        view: declared.view,
        title: project.name,
        width: "wide",
        height: "fill",
        data: { project: projectId },
      },
      true,
    );
  } catch (error) {
    console.warn("a project card was not put up:", error);
    return false;
  }
  projectFocus.pick(projectId);
  return true;
}

type Held = { projectId: string; before: string | null };

/**
 * The focus each open card found when it appeared, kept beside the layout
 * so a relaunch, which empties the stack while the layout keeps the focus,
 * still lets go of a focus a card set.
 */
const STORAGE_KEY = "infinitary.projectCardFocus";

function readHeld(): Map<string, Held> {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    return new Map(raw ? (JSON.parse(raw) as [string, Held][]) : []);
  } catch {
    return new Map();
  }
}

function writeHeld(held: ReadonlyMap<string, Held>): void {
  try {
    if (held.size === 0) globalThis.localStorage?.removeItem(STORAGE_KEY);
    else globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify([...held]));
  } catch {
    // A refused storage only loses the relaunch's release.
  }
}

/** The open project cards on the stack, by their ids in the panel. */
function openCards(records: ReturnType<typeof useShellStore.getState>["records"]): Set<string> {
  const ids = new Set<string>();
  for (const held of records) {
    if ("panelCard" in held && held.panelCard.panel === PROJECTS_PANEL) {
      if (held.panelCard.id.startsWith(CARD_PREFIX)) ids.add(held.panelCard.id);
    }
  }
  return ids;
}

/**
 * Lets go of the focus a project card set when the card goes (Hide), unless
 * the focus changed since: the focus the window had when the card appeared
 * comes back only while the window is still focused on the card's project.
 * A card hidden while another card, opened over it, still names its project
 * as the earlier focus hands that focus on, so the last Hide never restores
 * a project whose card is gone. Cards a relaunch left behind in storage
 * are let go at start, since the stack starts empty. The card is a stack
 * entry, so paging away from it keeps it, and its focus, until Hide.
 * Returns the stop function.
 */
export function startProjectCardFocus(): () => void {
  const held = readHeld();
  let known = openCards(useShellStore.getState().records);
  const release = (id: string) => {
    const card = held.get(id);
    held.delete(id);
    if (!card) return;
    for (const other of held.values()) {
      if (other.before === card.projectId) other.before = card.before;
    }
    if (card.before !== card.projectId && heldProjectFocus() === card.projectId) {
      projectFocus.pick(card.before);
    }
  };
  const releaseLeftovers = () => {
    for (const id of [...held.keys()]) if (!known.has(id)) release(id);
    writeHeld(held);
  };
  // The saved focus is the layout's, which reads null until the core's record is adopted.
  let stopWaiting = () => {};
  if (railStore.hydrated()) releaseLeftovers();
  else {
    stopWaiting = railStore.subscribe(() => {
      if (!railStore.hydrated()) return;
      stopWaiting();
      releaseLeftovers();
    });
  }
  const stopStore = useShellStore.subscribe((state) => {
    const now = openCards(state.records);
    for (const id of now) {
      if (!known.has(id)) {
        held.set(id, { projectId: id.slice(CARD_PREFIX.length), before: heldProjectFocus() });
      }
    }
    for (const id of known) if (!now.has(id)) release(id);
    known = now;
    writeHeld(held);
  });
  return () => {
    stopWaiting();
    stopStore();
  };
}
