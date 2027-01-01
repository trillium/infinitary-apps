import { onStage } from "@shared/cards";
import { changesOff } from "../devices/viewWords";
import {
  centerView,
  type EntryFrom,
  isHeldEntry,
  type StackEntry,
  stackEntry,
  stackOf,
} from "./stack";
import type { ShellState } from "./store";

/**
 * Going back to the last card the captain used (docs/keyboard.md, "Going
 * back to a card"): a card they opened, pressed, picked an answer on, or
 * replied under in this window, never one only paged past. This module
 * watches the store and is the list's one writer. Window memory only, as
 * card ids: a reload or a restart starts empty.
 */

export const USED_CARDS_MAX = 50;

/** The used cards, oldest first, and the one the last step back stands on. */
export type UsedCards = { ids: readonly string[]; at: string | null };

const NONE: UsedCards = { ids: [], at: null };

/** `cardId` is the newest used card; a use ends the steps back. */
export function withUsed(used: UsedCards, cardId: string): UsedCards {
  if (used.at === null && used.ids.at(-1) === cardId) return used;
  return {
    ids: [...used.ids.filter((id) => id !== cardId), cardId].slice(-USED_CARDS_MAX),
    at: null,
  };
}

/**
 * The cards to go back to, the first to try first: from the newest, or, while
 * the card a step back showed is still the one on screen, from the one used
 * before it, so each step goes one card earlier.
 */
export function earlierCards(used: UsedCards, onScreen: string | null): string[] {
  const from =
    used.at !== null && used.at === onScreen ? used.ids.indexOf(used.at) : used.ids.length;
  return used.ids
    .slice(0, from)
    .filter((id) => id !== onScreen)
    .reverse();
}

let used = NONE;
/** The step back under way; a newer one takes over from it. */
let step = 0;
/**
 * The card that step is opening, until it shows: that one opening goes through
 * the captain's own doors and is no use of the card. One put aside shows later,
 * once the first mate's computer brought it back.
 */
let opening: string | null = null;

export function noteCardUsed(cardId: string): void {
  used = withUsed(used, cardId);
}

export function forgetUsedCards(): void {
  used = NONE;
  step += 1;
  opening = null;
}

/** The card an entry shows, open or closed; a task's record, a browser or a panel's card shows none. */
function cardOf(entry: StackEntry | undefined): string | null {
  if (!entry) return null;
  return entry.pastCardId ?? (isHeldEntry(entry) ? null : entry.id);
}

/**
 * A row pressed in the list's column (docs/keyboard.md, "Side-by-side views").
 * The column tells it here: to the store the press only moves the keyboard to
 * the card's column, as ⌥⌘→ does for a card merely showing there.
 */
export function noteRowOpened(entry: StackEntry | undefined): void {
  const cardId = cardOf(entry);
  if (cardId !== null) noteCardUsed(cardId);
}

type Shown = Pick<
  ShellState,
  | "view"
  | "cards"
  | "cardIndex"
  | "heldBackCardIds"
  | "records"
  | "conversation"
  | "cardView"
  | "listOpen"
  | "viewBand"
>;

/** The stack's entry while it is what the window shows: not behind Settings, the list or the conversation. */
function entryOnScreen(s: Shown): StackEntry | undefined {
  return s.view === "home" && centerView(s) === "stack" ? stackEntry(s) : undefined;
}

export function canGoBack(s: Shown): boolean {
  return earlierCards(used, cardOf(entryOnScreen(s))).length > 0;
}

/** Whether the shown card's unsent reply or its picked answers changed to something the captain left there. */
function filledIn(s: ShellState, was: ShellState, cardId: string): boolean {
  if (s.replyDrafts[cardId] && s.replyDrafts[cardId] !== was.replyDrafts[cardId]) return true;
  if (s.replyNotes[cardId]?.length && s.replyNotes[cardId] !== was.replyNotes[cardId]) return true;
  const now = s.cardAnswers[cardId];
  const before = was.cardAnswers[cardId];
  // A frame reads its form again as it is drawn: only a reading that says something else is a pick.
  return (
    now !== undefined &&
    now !== before &&
    now.picked > 0 &&
    JSON.stringify(now.answers) !== JSON.stringify(before?.answers)
  );
}

/** Follows what the captain opens, fills in and replies under; what they press comes from `noteCardPress`. */
export function followUsedCards(
  subscribe: (listener: (state: ShellState, previous: ShellState) => void) => () => void,
): () => void {
  const opened = (cardId: string | null) => {
    if (cardId === null) return;
    if (cardId === opening) opening = null;
    else noteCardUsed(cardId);
  };
  return subscribe((s, was) => {
    // The keyboard moving to the card's column asks for focus too, and opens nothing (`noteRowOpened`).
    const columnMoved = s.columnFocus !== was.columnFocus;
    if (s.cardFocusRequest !== was.cardFocusRequest && s.cardFocusTarget !== null && !columnMoved)
      opened(cardOf(stackOf(s).find((entry) => entry.id === s.cardFocusTarget)));
    if (s.records !== was.records) {
      const front = s.records[0];
      if (front && "pastCardId" in front && !was.records.includes(front)) opened(front.pastCardId);
    }
    if (s.sendingReplies !== was.sendingReplies)
      for (const cardId of Object.keys(s.sendingReplies))
        if (!was.sendingReplies[cardId]) noteCardUsed(cardId);
    if (
      s.replyDrafts !== was.replyDrafts ||
      s.replyNotes !== was.replyNotes ||
      s.cardAnswers !== was.cardAnswers
    ) {
      const shown = cardOf(entryOnScreen(s));
      if (shown !== null && filledIn(s, was, shown)) noteCardUsed(shown);
    }
  });
}

type Shell = {
  getState: () => ShellState;
  subscribe: (listener: (state: ShellState) => void) => () => void;
};

/**
 * Settles once no choice on `cardId` is on its way: until its answer comes
 * the card is neither open here nor closed on the first mate's computer
 * (docs/card-threads.md, "A choice leaves at once").
 */
function choiceAnswered(shell: Shell, cardId: string): Promise<void> {
  const waits = (s: ShellState) =>
    s.presses.some(
      ({ intent, state }) =>
        intent.card === cardId &&
        state !== "accepted" &&
        (intent.kind === "choose" || intent.kind === "close"),
    );
  if (!waits(shell.getState())) return Promise.resolve();
  return new Promise((answered) => {
    const stop = shell.subscribe((s) => {
      if (waits(s)) return;
      stop();
      answered();
    });
  });
}

/** Whether `focusCard` can show this card: open, and on the stack or able to come back to it. */
function opensLive(s: ShellState, cardId: string): boolean {
  const card = s.cards.find((held) => held.id === cardId);
  if (!card) return false;
  return card.minimized ? !changesOff(s.thisMac) : onStage(card);
}

/** What the window shows now, to tell whether it moved while a step waited. */
function placeOf(s: Shown): string {
  return [s.view, centerView(s), stackEntry(s)?.id ?? ""].join(" ");
}

/** Where hiding the closed card a step opens returns to: the open card it came up over. */
function returnsTo(s: ShellState): EntryFrom | undefined {
  const entry = entryOnScreen(s);
  if (!entry) return undefined;
  if (entry.pastCardId === undefined) return isHeldEntry(entry) ? undefined : { cardId: entry.id };
  const held = s.records.find(
    (record) => "pastCardId" in record && record.pastCardId === entry.pastCardId,
  );
  return held && "pastCardId" in held ? held.from : undefined;
}

/**
 * Shows the last card the captain used, and one card earlier each time it is
 * asked again from there. An open card comes up live with the keyboard, one
 * put aside or snoozed comes back to the stack as Go to a card brings it, and
 * a closed one opens read-only. A card that can no longer be shown is passed
 * over. The window stays where it is when the captain moved to something else
 * while an answer was waited for: what shows is compared, never presses, since
 * a card frame tells the page of the command's own modifier keys late.
 */
export async function goBackToCard(shell: Shell): Promise<void> {
  step += 1;
  const mine = step;
  const place = placeOf(shell.getState());
  const superseded = () => mine !== step || placeOf(shell.getState()) !== place;
  for (const cardId of earlierCards(used, cardOf(entryOnScreen(shell.getState())))) {
    await choiceAnswered(shell, cardId);
    if (superseded()) return;
    const live = opensLive(shell.getState(), cardId);
    const closed = live ? null : await window.infinitary.cards.past(cardId).catch(() => null);
    if (superseded()) return;
    if (!live && !closed) continue;
    const s = shell.getState();
    const from = returnsTo(s);
    // The closed card the step before opened gives its place to this one. It goes first: hiding it
    // from behind this one would bring back the conversation it stood over.
    const leaving = entryOnScreen(s)?.pastCardId;
    const stepped = leaving !== undefined && leaving === used.at;
    used = { ...used, at: cardId };
    if (stepped) s.closePastCard(leaving);
    const aside = live && s.cards.some((card) => card.id === cardId && card.minimized);
    opening = cardId;
    if (live) s.focusCard(cardId);
    else s.openPastCard(cardId, from);
    if (!aside) opening = null;
    if (shell.getState().view !== "home") shell.getState().setView("home");
    return;
  }
}
