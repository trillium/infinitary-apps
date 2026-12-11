import {
  TRAIL_SETTLE_MS,
  type TrailTarget,
  type TrailWindowState,
  trailElementSchema,
} from "@shared/interactionTrail";
import { PANEL_KEY_CLICK_ACTION, PANEL_TRAIL_CLICK_ACTION } from "@shared/plugins/panelActionIds";
import { RECORD_BODY_PRESSES, RECORD_OPEN_CARD } from "../cards/recordBodyActions";
import { BUILTIN_PLUGIN_ID } from "../plugins/builtin/manifest";
import { centerView, shownEntry, stackOf } from "./stack";
import { useShellStore } from "./store";
import {
  controlOf,
  describeControl,
  hookOf,
  placeOf,
  type TrailElement,
  targetOfValue,
} from "./trailElement";

/**
 * The window page's half of the interaction trail (docs/interaction-trail.md):
 * it hears each press on a control, says what the window showed then, and a
 * second later whether anything changed; the bridge ties the requests the
 * press started to it. A gesture a panel's or card's frame raised joins the
 * press it came with; only a card body's own action begins one of its own.
 */

/** A frame's gestures that only tell the window about a press, which no handler answers. */
const ONLY_TELLS = new Set<string>([PANEL_KEY_CLICK_ACTION, PANEL_TRAIL_CLICK_ACTION]);

type Followed = { watch: (id: string, target: TrailTarget) => void };
let followed: Followed | null = null;

/** The bridge's trail, when this window keeps one: a browser page's does not. */
function trailOf() {
  const trail = typeof window === "undefined" ? undefined : window.infinitary?.trail;
  return trail?.kept ? trail : undefined;
}

/** The task of a card the window holds, when it names one. */
function taskOfCard(card: string | undefined): string | undefined {
  if (!card) return undefined;
  return hookOf(useShellStore.getState().cards.find((held) => held.id === card)?.taskId);
}

/**
 * The Settings section on screen. The Settings screen keeps its open tab to
 * itself and clears the store's `settingsSection` once it opens one, so the
 * store names a section only between a request and the screen taking it.
 */
function settingsShown(requested: string | null): string | undefined {
  const onScreen =
    typeof document === "undefined"
      ? undefined
      : document.querySelector("[data-settings-section]")?.getAttribute("data-settings-section");
  return hookOf(onScreen ?? requested);
}

/**
 * What the window shows now, and whether a press's target is in it: the
 * card it names among the window's cards, or with no card, any card or
 * open record of the task it names.
 */
export function windowState(target: TrailTarget = {}): TrailWindowState {
  const state = useShellStore.getState();
  const entry = shownEntry(state);
  const settings = state.view === "settings" ? settingsShown(state.settingsSection) : undefined;
  const shown = hookOf(entry?.id);
  const aimed = target.card !== undefined || target.task !== undefined;
  // A named card answers for itself: the task record a press came from
  // holds the task, never the card it opens.
  const held =
    target.card !== undefined
      ? state.cards.some((card) => card.id === target.card)
      : target.task !== undefined &&
        (state.cards.some((card) => card.taskId === target.task) ||
          state.records.some((record) => "taskId" in record && record.taskId === target.task));
  return {
    view: state.view,
    ...(settings ? { settings } : {}),
    center: centerView(state),
    ...(shown ? { shown } : {}),
    cards: stackOf(state).length,
    listOpen: Boolean(state.listOpen),
    ...(aimed ? { target: held ? ("in-window" as const) : ("not-in-window" as const) } : {}),
  };
}

/** `Node.ELEMENT_NODE`, named here so the check reads no DOM global. */
const ELEMENT_NODE = 1;

/** The key reminder or anything inside it. */
function inReminder(node: Node): boolean {
  return (
    node.nodeType === ELEMENT_NODE && (node as Element).closest("[data-key-reminder]") !== null
  );
}

/**
 * Whether elements came or went in the page: a menu opened, a view drawn.
 * Words that tick, such as a time, are no change, and neither is the key
 * reminder a click on any control with a key brings up, or a press that
 * did nothing would read as one that changed the window.
 */
export function windowMoved(
  records: Iterable<Pick<MutationRecord, "target" | "addedNodes" | "removedNodes">>,
): boolean {
  for (const record of records) {
    if (inReminder(record.target)) continue;
    for (const node of [...record.addedNodes, ...record.removedNodes])
      if (node.nodeType === ELEMENT_NODE && !inReminder(node)) return true;
  }
  return false;
}

/**
 * Hears presses and errors in the window's page from now on. Returns how
 * to stop. A window whose bridge keeps no trail hears nothing.
 */
export function followInteractions(doc: Document = document): () => void {
  const trail = trailOf();
  if (!trail) return () => {};
  let moved = 0;
  const observer = new MutationObserver((records) => {
    if (windowMoved(records)) moved += 1;
  });
  observer.observe(doc.body ?? doc.documentElement, { childList: true, subtree: true });
  const watch = (id: string, target: TrailTarget) => {
    const before = JSON.stringify(windowState(target));
    const movedBefore = moved;
    window.setTimeout(() => {
      const state = windowState(target);
      trail.settle(id, {
        changed: moved !== movedBefore || JSON.stringify(state) !== before,
        state,
      });
    }, TRAIL_SETTLE_MS);
  };
  followed = { watch };
  const onClick = (event: MouseEvent) => {
    // A script's click is no press of the captain's.
    if (!event.isTrusted) return;
    const control = controlOf(event.target instanceof Element ? event.target : null);
    if (!control) return;
    const place = placeOf(control);
    const task = place.task ?? taskOfCard(place.card);
    const target: TrailTarget = {
      ...(place.card ? { card: place.card } : {}),
      ...(task ? { task } : {}),
    };
    const id = trail.begin({
      via: "press",
      element: describeControl(control),
      ...place,
      ...target,
      state: windowState(target),
    });
    if (id) watch(id, target);
  };
  const onError = (event: ErrorEvent) => {
    const error: unknown = event.error;
    trail.error(event.message || String(error), error instanceof Error ? error.stack : undefined);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    const reason: unknown = event.reason;
    trail.error(
      reason instanceof Error ? reason.message : String(reason),
      reason instanceof Error ? reason.stack : undefined,
    );
  };
  // Heard at capture, since a control may go with its own click.
  doc.addEventListener("click", onClick, true);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    followed = null;
    observer.disconnect();
    doc.removeEventListener("click", onClick, true);
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}

/**
 * A press inside a panel's frame, which the window's page does not hear:
 * the panel's page names the control it pressed (`PANEL_TRAIL_CLICK_ACTION`),
 * and the press begins here, placed by the frame around it.
 */
export function framePressed(frame: TrailElement | null, element: string, panel: string): void {
  const trail = trailOf();
  if (!trail || !trailElementSchema.safeParse(element).success) return;
  const place = frame ? placeOf(frame) : {};
  const named = hookOf(panel);
  const target: TrailTarget = {
    ...(place.card ? { card: place.card } : {}),
    ...(place.task ? { task: place.task } : {}),
  };
  const id = trail.begin({
    via: "frame",
    element,
    ...place,
    ...(named ? { panel: named } : {}),
    state: windowState(target),
  });
  if (id) followed?.watch(id, target);
}

/**
 * Runs a frame's action as a handler of the press it came with, keeping
 * how it ended: answered, answered `false` (it declined, as a pointing
 * whose target is gone does), or refused. A panel's page names its own
 * presses (`framePressed`), so its actions only join one: a hover's peek,
 * a kept place or a drawn body is no press. A card body's frame and a task
 * record's body name none, so a card body's declared action, or a record
 * body's action only a click raises (`RECORD_BODY_PRESSES`), with no press
 * before it begins its own.
 */
export async function traceFrameAction<T>(
  frame: TrailElement | null,
  plugin: string,
  action: string,
  value: unknown,
  run: () => T | Promise<T>,
): Promise<T> {
  const trail = trailOf();
  if (!trail || ONLY_TELLS.has(action)) return run();
  // A record body names the card a Cards row opens as `id` (`record.frame.js`).
  const target =
    plugin === BUILTIN_PLUGIN_ID && action === RECORD_OPEN_CARD
      ? targetOfValue({ cardId: (value as { id?: unknown } | null)?.id })
      : targetOfValue(value);
  const aimed = target.card !== undefined || target.task !== undefined;
  let id = trail.pressing();
  // A press that began on the frame around it learns here whether the card
  // or task its action names is in the window.
  const state = id && aimed ? windowState(target) : undefined;
  // Only a card body's frame mounts as the host's own (`cards/PrototypeBody.tsx`).
  const begins =
    plugin === "host" || (plugin === BUILTIN_PLUGIN_ID && RECORD_BODY_PRESSES.has(action));
  if (!id && begins) {
    const place = frame ? placeOf(frame) : {};
    const placed = { ...place, ...target };
    id = trail.begin({
      via: "frame",
      element: `frame-action[action=${hookOf(action) ?? "unnamed"}]`,
      ...placed,
      state: windowState(placed),
    });
    if (id) followed?.watch(id, placed);
  }
  const token = id ? trail.frameStep(id, action, target, state) : null;
  try {
    const answer = await run();
    if (token)
      trail.frameDone(token, answer === false ? { ok: true, declined: true } : { ok: true });
    return answer;
  } catch (error) {
    if (token)
      trail.frameDone(token, {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    throw error;
  }
}
