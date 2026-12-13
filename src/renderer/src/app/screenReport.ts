import { randomId } from "@shared/randomId";
import { SCREENS, type ScreenShow, type ScreenShown } from "@shared/screens";
import { changesOff, isView } from "../devices/viewWords";
import { readCardsAgain } from "./cardsReadAgain";
import { centerView, stackEntry, withoutKey } from "./stack";
import type { ShellGet, ShellSet, ShellState } from "./store";

// This window's side of the screens (docs/screens.md): it tells the first
// mate which card it shows in front, and follows what a program the captain
// allowed asks of it - a card brought to the front, a press drawn.

const SCREEN_KEY = "infinitary.screenId";

/**
 * This window's screen, the same across its reloads: a window's session
 * storage is its own, and a new window starts with none.
 */
export function screenIdOfWindow(): string {
  const made = `window-${randomId()}`;
  try {
    const storage = globalThis.sessionStorage;
    const kept = storage?.getItem(SCREEN_KEY);
    if (kept) return kept;
    storage?.setItem(SCREEN_KEY, made);
  } catch {
    // Refused storage: a reload is a new screen, and the old one goes with its link.
  }
  return made;
}

/**
 * The card this window shows in front: the stack's entry while the stack is
 * the view on the stage at home, and only an open card - a task's record, a
 * past card or a browser in the stack is none.
 */
export function frontCardOf(
  s: Pick<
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
  >,
): string | null {
  if (s.view !== "home" || centerView(s) !== "stack") return null;
  const entry = stackEntry(s);
  if (!entry || entry.recordTaskId || entry.pastCardId || entry.browserTaskId) return null;
  return s.cards.some((card) => card.id === entry.id) ? entry.id : null;
}

/** Whether a store change can move what `frontCardOf` reads. */
function frontMoved(state: ShellState, previous: ShellState): boolean {
  return (
    state.view !== previous.view ||
    state.cards !== previous.cards ||
    state.cardIndex !== previous.cardIndex ||
    state.heldBackCardIds !== previous.heldBackCardIds ||
    state.records !== previous.records ||
    state.conversation !== previous.conversation ||
    state.cardView !== previous.cardView ||
    state.listOpen !== previous.listOpen ||
    state.viewBand !== previous.viewBand
  );
}

/** What a frame asks of this window, applied to the store. */
export function followScreenShow(
  get: ShellGet,
  set: ShellSet,
  screen: string,
  show: ScreenShow,
): void {
  if (show.screen !== undefined) {
    if (show.screen === screen) void bringToFront(get, show.card);
    return;
  }
  if (show.press !== undefined) {
    const press = show.press;
    // A card this window does not hold has no button to draw.
    if (get().cards.some((card) => card.id === show.card))
      set((s) => ({ programPresses: { ...s.programPresses, [show.card]: press } }));
    return;
  }
  if (show.release !== undefined && get().programPresses[show.card] === show.release)
    set((s) => ({ programPresses: withoutKey(s.programPresses, show.card) }));
}

async function bringToFront(get: ShellGet, cardId: string): Promise<void> {
  if (get().view !== "home") get().setView("home");
  if (get().focusCard(cardId)) return;
  // A card opened since this window last read the stack.
  await readCardsAgain(get).catch(() => {});
  get().focusCard(cardId);
}

/**
 * Starts this window's screen: reports its front card now, on each change
 * and at each welcome, and follows the frames a program's asks send.
 * Answers how to stop, or null where this window's API has no screens.
 */
export function startScreenReport(
  get: ShellGet,
  set: ShellSet,
  subscribe: (listener: (state: ShellState, previous: ShellState) => void) => () => void,
): (() => void) | null {
  const cards = window.infinitary.cards;
  const report = cards.screenShown;
  if (!report || !cards.onScreenShow) return null;
  const screen = screenIdOfWindow();
  let keeps = false;
  // What the first mate holds for this screen, so an unchanged view sends nothing.
  let held: string | null = null;
  const visible = () => typeof document === "undefined" || document.visibilityState === "visible";
  const send = (again: boolean) => {
    if (!keeps || changesOff(get().thisMac)) return;
    const shown: ScreenShown = { screen, card: frontCardOf(get()), visible: visible() };
    const key = `${shown.card ?? ""}\n${shown.visible}`;
    if (!again && key === held) return;
    held = key;
    void report(shown).catch(() => {
      // Unheard: the next change or welcome sends it again.
      if (held === key) held = null;
    });
  };
  // A view knows from its home's welcome (docs/view.md, "What the cards there read"); the
  // first mate's own computer asks its own, which a command an earlier version started may run.
  const homeKeepsScreens = async (): Promise<boolean> => {
    const mac = get().thisMac;
    if (isView(mac)) return mac.screens === true;
    return (await window.infinitary.app.healthcheck()).changes?.includes(SCREENS) ?? false;
  };
  const welcome = async () => {
    // A press's release sent while the link was down is never sent again: a
    // press still drawn would leave the card's buttons waiting until it leaves.
    if (Object.keys(get().programPresses).length > 0) set({ programPresses: {} });
    // Asked only over a loaded stack, as ./cardDrafts.ts asks: before it a view may not yet
    // know it is one, and would ask its home a healthcheck it never answers views.
    if (!get().cardsSnapshotLoaded) return;
    try {
      keeps = await homeKeepsScreens();
    } catch {
      keeps = false;
    }
    send(true);
  };
  const stopHearing = cards.onScreenShow((show) => followScreenShow(get, set, screen, show));
  const shownOrHidden = () => send(false);
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", shownOrHidden);
  const stopFollowing = subscribe((state, previous) => {
    // Each welcome, as ./cardDrafts.ts reads it: the link came back, replayed
    // or not, or a Mac this one controls came back in reach; the first mate
    // there may have restarted and kept no screen.
    const before = previous.thisMac;
    const now = state.thisMac;
    if (before !== now && now && before?.role === now.role) {
      const back =
        (now.linkBack ?? 0) > (before.linkBack ?? 0) ||
        (now.caughtUp ?? 0) > (before.caughtUp ?? 0) ||
        (now.role === "view" && changesOff(before) && !changesOff(now));
      if (back) {
        void welcome();
        return;
      }
    }
    if (
      before?.role !== now?.role ||
      (state.cardsSnapshotLoaded && !previous.cardsSnapshotLoaded)
    ) {
      void welcome();
      return;
    }
    if (frontMoved(state, previous)) send(false);
  });
  void welcome();
  return () => {
    stopHearing();
    stopFollowing();
    if (typeof document !== "undefined")
      document.removeEventListener("visibilitychange", shownOrHidden);
  };
}
