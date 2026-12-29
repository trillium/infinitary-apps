import { type TrailTarget, trailHookSchema } from "@shared/interactionTrail";

/**
 * How the interaction trail reads a pressed control off its markup
 * (docs/interaction-trail.md): by its tag, role, id and the app's own data
 * hooks, never its words. The window's page and a panel's page share it,
 * and it reads no store, so a panel's page carries none.
 */

/** An element as the trail reads it: its tag, its attributes, and its ancestors by `closest`. */
export type TrailElement = {
  readonly tagName: string;
  getAttribute(name: string): string | null;
  getAttributeNames(): string[];
  closest(selector: string): TrailElement | null;
};

/** What a press counts as pressing: a control, never the space around one. */
export const TRAIL_CONTROLS = [
  "button",
  "a[href]",
  "input",
  "select",
  "textarea",
  "summary",
  "label",
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  '[role="option"]',
  '[role="tab"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  "[data-key-command]",
  "[data-inf-action]",
].join(",");

/** The attributes that name a card's or a task's entry around a control, nearest first. */
const ENTRY_HOOKS = [
  "data-stage-entry-id",
  "data-list-row-id",
  "data-conversation-card",
  "data-last-turn-card",
] as const;

/** How many of a control's data hooks its descriptor names. */
const HOOKS_MOST = 6;

const DATA_NAME = /^data-[\w-]{1,40}$/;

/** An id the markup carries, or undefined for words or anything longer than an id. */
export function hookOf(value: string | null | undefined): string | undefined {
  return value && trailHookSchema.safeParse(value).success ? value : undefined;
}

/** The control a press landed in, or null for a press on no control. */
export function controlOf(target: TrailElement | null): TrailElement | null {
  return target?.closest(TRAIL_CONTROLS) ?? null;
}

/**
 * A control as its markup names it, such as
 * `button[data-key-command=board.show-card]`: its tag, role and id, then
 * up to six data hooks, each with its value when the value is an id.
 */
export function describeControl(control: TrailElement): string {
  const tag = control.tagName.toLowerCase().replace(/[^\w-]/g, "") || "element";
  const parts = [tag];
  const role = hookOf(control.getAttribute("role"));
  if (role) parts.push(`[role=${role}]`);
  const id = hookOf(control.getAttribute("id"));
  if (id) parts.push(`#${id}`);
  let hooks = 0;
  for (const name of control.getAttributeNames()) {
    if (hooks >= HOOKS_MOST || !DATA_NAME.test(name)) continue;
    const value = control.getAttribute(name) ?? "";
    const named = value === "" ? `[${name}]` : hookOf(value) ? `[${name}=${value}]` : null;
    if (!named) continue;
    parts.push(named);
    hooks += 1;
  }
  let text = parts.join("");
  while (text.length > 240 && parts.length > 1) {
    parts.pop();
    text = parts.join("");
  }
  return text;
}

/**
 * What a stage or list entry's id aims at: a task for a task's tab
 * (`record:`, `browser:`, `crewmate:`), a card for a past card or a live one,
 * nothing for the conversation or a panel's card.
 */
export function targetOfEntry(entryId: string | undefined): TrailTarget {
  if (!hookOf(entryId) || !entryId) return {};
  const tab = /^(?:record|browser|crewmate):(.+)$/.exec(entryId);
  if (tab) return hookOf(tab[1]) ? { task: tab[1] as string } : {};
  if (entryId.startsWith("past:")) {
    const card = hookOf(entryId.slice("past:".length));
    return card ? { card } : {};
  }
  if (entryId === "conversation" || entryId.startsWith("panel-card:")) return {};
  return { card: entryId };
}

/** What a frame's action value names: its `cardId` and `taskId`, when they are ids. */
export function targetOfValue(value: unknown): TrailTarget {
  if (!value || typeof value !== "object") return {};
  const named = value as { cardId?: unknown; taskId?: unknown };
  const card = typeof named.cardId === "string" ? hookOf(named.cardId) : undefined;
  const task = typeof named.taskId === "string" ? hookOf(named.taskId) : undefined;
  return { ...(card ? { card } : {}), ...(task ? { task } : {}) };
}

/**
 * Where in the window a control sits: the card or task of the entry around
 * it, the side panel it is in, and the window's region.
 */
export function placeOf(control: TrailElement): TrailTarget & { panel?: string; region?: string } {
  const entry = control.closest(ENTRY_HOOKS.map((name) => `[${name}]`).join(","));
  let entryId: string | undefined;
  for (const name of ENTRY_HOOKS) {
    entryId = hookOf(entry?.getAttribute(name));
    if (entryId) break;
  }
  const panel = hookOf(control.closest("[data-side-panel]")?.getAttribute("data-side-panel"));
  const region = hookOf(
    control.closest("[data-window-region]")?.getAttribute("data-window-region"),
  );
  return {
    ...targetOfEntry(entryId),
    ...(panel ? { panel } : {}),
    ...(region ? { region } : {}),
  };
}
