import type { PageState } from "@shared/screenState";
import type { ThisMac } from "@shared/thisMac";
import { taskKeyIndex } from "../cards/taskLinks";
import { ownLogPage } from "../webView/clientLog";
import { windowState } from "./interactionTrail";
import { screenIdOfWindow } from "./screenReport";
import { centerView, type StackEntry, shownEntry } from "./stack";
import { useShellStore } from "./store";
import { hookOf } from "./trailElement";

/**
 * This page's half of the state the first mate reads (`screen-state.md`,
 * docs/screens.md, "Reading a head's state"): what only the page knows - what
 * it shows, how its link stands, the size and theme it draws in. It answers
 * ids and kinds, never a card's words or what was typed; the app around the
 * page adds the build, the window's frame and the errors.
 */

/** What the stage's front entry is, as a kind the first mate can say. */
function entryKind(entry: StackEntry): string {
  if (entry.recordTaskId !== undefined) return "task-record";
  if (entry.pastCardId !== undefined) return "past-card";
  if (entry.browserTaskId !== undefined) return "task-browser";
  if (entry.crewmateTaskId !== undefined) return "crewmate";
  if (entry.panelCard !== undefined) return "panel-card";
  if (entry.conversation !== undefined) return "conversation";
  return "card";
}

/** How the link to the first mate stands, as the window itself reads it from `thisMac`. */
export function linkOf(mac: ThisMac | null, homeVersion: string | undefined): PageState["link"] {
  const view = mac?.role === "view" ? mac : null;
  const replaying = view?.replaying === true;
  const state: PageState["link"]["state"] = !view
    ? "live"
    : view.contact === "in-reach"
      ? replaying
        ? "catching-up"
        : "live"
      : view.contact === "reaching"
        ? "catching-up"
        : "out-of-reach";
  return {
    state,
    ...(view?.heardAt ? { lastHeard: view.heardAt } : {}),
    welcomes: mac ? 1 + (mac.linkBack ?? 0) : 0,
    replaying,
    tooFarApart: view?.readOnly != null,
    ...(homeVersion ? { homeVersion } : {}),
  };
}

/** The ids of the side panels drawn open, as the markup names them. */
function openPanels(doc: Document): string[] {
  const ids: string[] = [];
  for (const root of doc.querySelectorAll("[data-side-panel]:not([data-side-panel-collapsed])")) {
    const id = hookOf(root.getAttribute("data-side-panel"));
    if (id && !(root as HTMLElement).hidden && !ids.includes(id)) ids.push(id);
  }
  return ids.slice(0, 16);
}

/** The sheet open over the window, by its id, or `dialog` for one the markup does not name. */
function openSheet(doc: Document): string | undefined {
  const sheet = doc.querySelector('[role="dialog"]');
  return sheet ? (hookOf(sheet.id) ?? "dialog") : undefined;
}

export async function readPageState(doc: Document = document): Promise<PageState> {
  const state = useShellStore.getState();
  const entry = shownEntry(state);
  const taskId = entry?.recordTaskId ?? entry?.browserTaskId ?? entry?.crewmateTaskId;
  // The key is what the first mate and the captain name a task by; the id stands in until the board is read.
  const task = taskId === undefined ? undefined : (taskKeyIndex.byId(taskId)?.key ?? taskId);
  const homeVersion = await window.infinitary.app
    .healthcheck()
    .then((info) => info.version)
    .catch(() => undefined);
  // A bare identifier: the build's define replaces only that spelling, never a property of globalThis.
  const stamped =
    typeof __INF_RENDERER_COMMIT__ === "undefined" ? undefined : __INF_RENDERER_COMMIT__;
  const shown = entry ? hookOf(entry.id) : undefined;
  const kind = entry ? hookOf(entryKind(entry)) : undefined;
  const tab = entry?.recordTaskId !== undefined ? (entry.recordView ?? "info") : undefined;
  const sheet = openSheet(doc);
  return {
    screen: screenIdOfWindow(),
    ...(ownLogPage() ? { logPage: ownLogPage() as string } : {}),
    ...(stamped && /^[a-f0-9]{40,64}$/.test(stamped) ? { page: stamped } : {}),
    window: {
      appWidth: Math.round(window.innerWidth),
      appHeight: Math.round(window.innerHeight),
      focused: doc.hasFocus(),
      hidden: doc.visibilityState !== "visible",
      theme: state.theme === "dark" ? "dark" : "light",
    },
    showing: {
      window: windowState(),
      ...(shown && kind ? { entry: { kind, id: shown } } : {}),
      ...(hookOf(task) ? { task: hookOf(task) as string } : {}),
      ...(tab && hookOf(tab) ? { tab } : {}),
      conversation: centerView(state) === "conversation",
      panels: openPanels(doc),
      ...(sheet ? { sheet } : {}),
    },
    link: linkOf(state.thisMac, homeVersion),
  };
}
