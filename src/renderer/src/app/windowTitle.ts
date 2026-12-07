import { type Card, mergeEffectOf } from "@shared/cards";
import type { TaskView } from "@shared/tasks";
import { cardTaskOf, type TaskRows } from "../cards/cardTask";
import { CARD_BUTTONS } from "../cards/footerLift";
import { taskKeyIndex } from "../cards/taskLinks";
import { isCardOverlayPage } from "../overlay/overlayPage";
import { type FrontShows, frontShows } from "./frontShows";
import { followKeyReminders, keyReminders } from "./keyReminderState";
import { type ShellState, useShellStore } from "./store";
import { focusTyping, followFocus } from "./typingMarkState";

/**
 * The window's title for other programs (docs/keyboard.md, "The window title
 * for other programs"): while Keyboard settings' switch is on, the title
 * names what the window shows and where focus is, as `name:value` fields
 * that voice control and automation programs match. The fields, their order
 * and their values are a contract those programs' scripts are written
 * against, so a field is only ever added; a change to what one means raises
 * `inf`.
 */

/** The title while the switch is off, as the page's own `<title>` names it. */
const PLAIN_TITLE = "Infinitary";
const SETTLE_MS = 50;

export type FocusPart =
  | "message"
  | "card"
  | "body"
  | "reply"
  | "buttons"
  | "find"
  | "search"
  | "panel"
  | "settings"
  | "browser"
  | "address"
  | "none";

/** Where focus is: the part, the side panel holding it, and whether it is in a text field (undefined until a frame has said). */
export type TitleFocus = { part: FocusPart; panel?: string; typing?: boolean };

export type TitleState = Pick<
  ShellState,
  "view" | "cards" | "cardIndex" | "heldBackCardIds" | "records" | "cardView" | "listOpen"
> & {
  window: "main" | "overlay";
  /** The open Settings section's id (`shownSettingsSection`). */
  settings: string | undefined;
  tasks: TaskRows<Pick<TaskView, "key">>;
};

export type TitleField = readonly [name: string, value: string];

type CardKind = "merge" | "decision" | "note";

/**
 * A card that declared itself a question (`asking`) is a decision here: the
 * card store keeps no such column, so a restart would change its kind.
 */
function kindOf(card: Pick<Card, "actions">): CardKind {
  if (card.actions.some((action) => mergeEffectOf(action) !== undefined)) return "merge";
  return card.actions.length > 0 ? "decision" : "note";
}

/** The buttons a choice key can press, its way to say no left out; a live note's Done is its one. */
function choicesOf(card: Pick<Card, "actions" | "noteDone">): number {
  if (card.actions.length === 0) return card.noteDone ? 1 : 0;
  return card.actions.filter((action) => !action.declines).length;
}

function taskKeyOf(
  shows: FrontShows,
  card: Card | undefined,
  tasks: TitleState["tasks"],
): string | undefined {
  if (card) return cardTaskOf(card, tasks)?.key;
  if (shows.kind === "task") return tasks.byId(shows.taskId)?.key;
  return undefined;
}

/**
 * The title's fields in their fixed order. A field with no value, or with a
 * value a space would split, is left out: a program reading the title splits
 * it at spaces and at each field's first colon.
 */
export function titleFields(state: TitleState, focus: TitleFocus): TitleField[] {
  const home = state.view === "home";
  const shows = frontShows(state);
  const card =
    shows.kind === "card" ? state.cards.find((each) => each.id === shows.cardId) : undefined;
  const wanted: [string, string | number | undefined][] = [
    ["inf", 1],
    ["window", state.window],
    ["view", state.view],
    ["settings", home ? undefined : state.settings],
    ["shown", home ? shows.kind : undefined],
    ["kind", card && kindOf(card)],
    ["choices", card && choicesOf(card)],
    ["card", shows.kind === "card" || shows.kind === "past-card" ? shows.cardId : undefined],
    ["task", taskKeyOf(shows, card, state.tasks)],
    ["tab", shows.kind === "task" ? shows.tab : undefined],
    ["panel", focus.panel ?? (shows.kind === "panel" ? shows.panel : undefined)],
    ["focus", focus.part],
    ["typing", focus.typing === undefined ? undefined : focus.typing ? "yes" : "no"],
  ];
  return wanted.flatMap(([name, value]) => {
    const text = value === undefined ? "" : String(value);
    return /^\S+$/.test(text) ? [[name, text] as const] : [];
  });
}

export function titleText(fields: readonly TitleField[]): string {
  return `${PLAIN_TITLE} — ${fields.map(([name, value]) => `${name}:${value}`).join(" ")}`;
}

/**
 * The shown entry's parts a focused element can sit in; a part drawn inside
 * another comes first.
 */
const CARD_PARTS: readonly (readonly [selector: string, part: FocusPart])[] = [
  ["[data-card-find-field]", "find"],
  ["[data-browser-address]", "address"],
  [CARD_BUTTONS, "buttons"],
  ["[data-card-reply], [data-crew-composer]", "reply"],
  ["[data-browser-page]", "browser"],
  ["[data-card-body]", "body"],
];

function deepActive(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

/** Where this page's focus is, read from the parts the window paints (app/regions.ts). */
export function readTitleFocus(
  state: Pick<ShellState, "view" | "commandSearchOpen">,
  shows: FrontShows,
): TitleFocus {
  const typing = focusTyping();
  const at = (part: FocusPart, panel?: string): TitleFocus => ({
    part,
    ...(panel ? { panel } : {}),
    ...(typing === undefined ? {} : { typing }),
  });
  const active = deepActive();
  if (state.commandSearchOpen || active?.closest("[data-command-search]")) return at("search");
  if (!active || active === document.body || active === document.documentElement) return at("none");
  if (state.view === "settings") return at("settings");
  if (active.closest('[data-window-region="main-message"], [data-overlay-message]'))
    return at("message");
  const side = active.closest<HTMLElement>("[data-side-panel]");
  if (side) return at("panel", side.dataset.sidePanel);
  if (active.closest('[data-window-region="panel"]')) return at("panel");
  if (!active.closest('[data-window-region="card"], [data-card-layer]')) return at("none");
  if (shows.kind === "panel") return at("panel");
  const inside = CARD_PARTS.find(([selector]) => active.closest(selector));
  return at(inside ? inside[1] : "card");
}

function readTitle(): string {
  const shell = useShellStore.getState();
  const state: TitleState = {
    ...shell,
    window: isCardOverlayPage() ? "overlay" : "main",
    settings: shell.shownSettingsSection ?? undefined,
    tasks: taskKeyIndex,
  };
  return titleText(titleFields(state, readTitleFocus(shell, frontShows(shell))));
}

function writeTitle(text: string): void {
  // Electron copies the page's title to its window, where other programs read it.
  if (document.title !== text) document.title = text;
}

/**
 * Follows the switch and, while it is on, the shell, the board's task keys
 * and focus, frames' word on typing included, writing the title once each
 * burst of changes has settled for 50 ms. Off, the title is the plain one.
 */
export function startWindowTitle(): () => void {
  let stopOn: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(timer);
    timer = setTimeout(() => writeTitle(readTitle()), SETTLE_MS);
  };
  const turnOn = () => {
    const stops = [
      useShellStore.subscribe(settle),
      followFocus(settle),
      taskKeyIndex.subscribe(settle),
      taskKeyIndex.hold(),
    ];
    settle();
    return () => {
      for (const stop of stops) stop();
      clearTimeout(timer);
    };
  };
  const follow = () => {
    const on = keyReminders().windowTitle === true;
    if (on && !stopOn) stopOn = turnOn();
    if (!on && stopOn) {
      stopOn();
      stopOn = null;
      writeTitle(PLAIN_TITLE);
    }
  };
  const stopFollowing = followKeyReminders(follow);
  follow();
  return () => {
    stopFollowing();
    stopOn?.();
  };
}
