import { onLanguageChange } from "@shared/i18n/current";
import * as m from "@shared/i18n/messages.generated";
import { type ShownTab, tabShownOf, tabTaskOf } from "../cards/taskTabs";
import {
  type AreaTabs,
  keyboardColumn,
  lentAreaTabs,
  type PlaceState,
  type TabArea,
  watchAreaTabs,
  windowPlaceOf,
} from "./areaTabs";
import { type CenterView, stackEntry } from "./stack";
import { type ShellState, useShellStore } from "./store";

/**
 * The window's title names where the keyboard is, so a voice tool that picks
 * its commands by the window's title, such as Talon, can tell the views
 * apart (docs/view-follow.md, "The window title"): the app's name, the view,
 * then the view's shown tab, joined by `TITLE_JOIN`, such as
 * `Infinitary - Conversation - Cards`. The view and tab words are the ones
 * the window draws, so they follow its language. With "Window title names
 * the view" off, the title is the app's name alone.
 */

/** The app's name, which starts every title; the page's own `<title>`. */
export const TITLE_APP = "Infinitary";
/** What joins the title's parts; a Talon file's title pattern matches it. */
export const TITLE_JOIN = " - ";

/** The fixed word of each task tab: a Browser tab's page title changes as it browses. */
const TASK_TAB_WORDS: Record<ShownTab, () => string> = {
  info: m.taskTabInfo,
  timeline: m.taskTabTimeline,
  cards: m.taskTabCards,
  files: m.taskTabFiles,
  activity: m.taskTabActivity,
  crewmate: m.taskTabCrewmate,
  browser: m.cardBrowserWord,
};

const CONVERSATION_VIEW_WORDS = {
  everything: m.shellConversationEverything,
  cards: m.shellConversationCards,
} as const;

export type TitleState = PlaceState &
  Pick<ShellState, "cardIndex"> &
  Partial<Pick<ShellState, "windowTitleNamesView">>;

const shownLabel = (tabs: AreaTabs | undefined): string | undefined =>
  tabs?.tabs[tabs.shown]?.label;

/** The title's parts after the app's name, for the window as `s`, the keyboard's `column` and the lent tabs leave it. */
export function viewTitleParts(
  s: TitleState,
  column: () => CenterView | null,
  lent: (area: TabArea) => AreaTabs | undefined,
): string[] {
  if (s.windowTitleNamesView === false) return [];
  const place = windowPlaceOf(s, column);
  if (place === "settings") {
    const tab = shownLabel(lent("settings"));
    return tab ? [m.shellTopBarSettings(), tab] : [m.shellTopBarSettings()];
  }
  if (place === "conversation") {
    // The drawn view first: the store's own copy of it can lag a drawing a message brought up.
    const view =
      shownLabel(lent("conversation")) ??
      CONVERSATION_VIEW_WORDS[s.conversation?.view ?? "everything"]();
    return [m.shellConversationHeading(), view];
  }
  if (place === "list") return [m.uiCardListShow()];
  const entry = stackEntry(s);
  const kind = entry && tabTaskOf(entry) ? tabShownOf(entry) : undefined;
  return kind ? [m.uiCardListStack(), TASK_TAB_WORDS[kind]()] : [m.uiCardListStack()];
}

export function windowTitleOf(
  s: TitleState,
  column: () => CenterView | null,
  lent: (area: TabArea) => AreaTabs | undefined,
): string {
  return [TITLE_APP, ...viewTitleParts(s, column, lent)].join(TITLE_JOIN);
}

/**
 * Keeps the document's title, which the window takes as its own, naming
 * where the keyboard is, from now until the returned function stops it.
 */
export function followWindowTitle(doc: Document = document): () => void {
  let pending = false;
  const write = () => {
    pending = false;
    const title = windowTitleOf(useShellStore.getState(), keyboardColumn, lentAreaTabs);
    if (doc.title !== title) doc.title = title;
  };
  // The store, a lend and focus can each move in the same turn: one write after them all.
  const soon = () => {
    if (pending) return;
    pending = true;
    queueMicrotask(write);
  };
  // Focus going into a card's frame moves no focus in this document: the
  // window's blur says it went, and the frame element is the active one after it.
  const frame = () => window.setTimeout(soon, 0);
  write();
  const stops = [useShellStore.subscribe(soon), watchAreaTabs(soon), onLanguageChange(soon)];
  doc.addEventListener("focusin", soon);
  window.addEventListener("blur", frame);
  return () => {
    for (const stop of stops) stop();
    doc.removeEventListener("focusin", soon);
    window.removeEventListener("blur", frame);
  };
}
