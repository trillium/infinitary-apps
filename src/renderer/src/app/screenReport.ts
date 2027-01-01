import { SCREEN_MOVES } from "@shared/fork_screenMoves";
import { SCREEN_VIEW } from "@shared/fork_screenView";
import { randomId } from "@shared/randomId";
import {
  PAGE_SCREEN_PREFIX,
  PAGE_SCREENS,
  SCREENS,
  type ScreenShow,
  type ScreenShown,
} from "@shared/screens";
import { changesOff, isView } from "../devices/viewWords";
import { isWebViewPage } from "../webView/webViewPage";
import { readCardsAgain } from "./cardsReadAgain";
import { onPinChange, pinnedNow, setPin } from "./fork_screenPin";
import { onCardViewMoved, shownCardView } from "./fork_shownCardView";
import { centerView, stackEntry, withoutKey } from "./stack";
import type { ShellGet, ShellSet, ShellState } from "./store";

// This window's side of the screens (docs/screens.md): it tells the first
// mate which card it shows in front, and follows what a program the captain
// allowed asks of it - a card brought to the front, a press drawn.

const SCREEN_KEY = "infinitary.screenId";
// A page's own key: an id a tab kept as a window's before pages were screens is never reused as one.
const PAGE_SCREEN_KEY = "infinitary.pageScreenId";

/**
 * This window's or web view page's screen, the same across its reloads: a
 * tab's or window's session storage is its own, and a new one starts with
 * none. A page mints `page-<id>`, a window `window-<id>`.
 */
export function screenIdOfWindow(): string {
  const page = isWebViewPage();
  const key = page ? PAGE_SCREEN_KEY : SCREEN_KEY;
  const made = `${page ? PAGE_SCREEN_PREFIX : "window-"}${randomId()}`;
  try {
    const storage = globalThis.sessionStorage;
    const kept = storage?.getItem(key);
    if (kept) return kept;
    storage?.setItem(key, made);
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

/**
 * The task record in front, with the tab it shows: a record's own views
 * (`info`, `timeline`, `cards`, `files`, `activity`), the task's `browser`
 * or its `crewmate` tab. Null when the stage shows no task.
 */
export function frontRecordOf(
  s: Parameters<typeof frontCardOf>[0],
): { task: string; tab: string } | null {
  if (s.view !== "home" || centerView(s) !== "stack") return null;
  const entry = stackEntry(s);
  if (!entry) return null;
  if (entry.recordTaskId) return { task: entry.recordTaskId, tab: entry.recordView ?? "info" };
  if (entry.browserTaskId) return { task: entry.browserTaskId, tab: "browser" };
  if (entry.crewmateTaskId) return { task: entry.crewmateTaskId, tab: "crewmate" };
  return null;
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

/** How long a scroll must rest before its place is reported. */
const SCROLL_SETTLED_MS = 300;

/** The front card's or record's place with its heading in view, or null when there is no reading area. */
async function placeToReport() {
  // Loaded when first read: the place reads the card page's frames, which this module is loaded before.
  const { headingsOf, placeWith, readingOf } = await import("./fork_screenPlace");
  const reading = readingOf();
  if (!reading) return null;
  try {
    return placeWith(reading.scroller, await headingsOf(reading));
  } catch {
    return placeWith(reading.scroller, []);
  }
}

/** What a frame asks of this window, applied to the store. */
export function followScreenShow(
  get: ShellGet,
  set: ShellSet,
  screen: string,
  show: ScreenShow,
): void {
  if (show.screen !== undefined) {
    if (show.screen === screen) {
      // The core refuses a show_card to everyone but the pinning program, so this one lifts it.
      setPin(null);
      void bringToFront(get, show.card);
    }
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
  // Whether the home takes `place`, `pinned` and a window's task record (`screen-moves`).
  let movesKept = false;
  // Whether it takes `view` (`screen-view`).
  let viewKept = false;
  // What the first mate holds for this screen, so an unchanged view sends nothing.
  let held: string | null = null;
  // The front last sent, so a change of it is reported before its place is read.
  let frontReported = "";
  // Counts the sends, so a place read that a newer send overtook is dropped.
  let sends = 0;
  const visible = () => typeof document === "undefined" || document.visibilityState === "visible";
  const send = (again: boolean) => {
    if (!keeps || changesOff(get().thisMac)) return;
    const record = isWebViewPage() || movesKept ? frontRecordOf(get()) : null;
    const base: ScreenShown = {
      screen,
      card: frontCardOf(get()),
      visible: visible(),
      ...(isWebViewPage() ? { kind: "browser" as const } : {}),
      ...(record ? { record } : {}),
      ...(movesKept && pinnedNow()
        ? { pinned: pinnedNow() as NonNullable<ReturnType<typeof pinnedNow>> }
        : {}),
    };
    if (viewKept) base.view = shownCardView(base.card)?.read() ?? null;
    const emit = (shown: ScreenShown) => {
      const key = `${shown.card ?? ""}\n${shown.visible}\n${record ? `${record.task}\n${record.tab}` : ""}\n${JSON.stringify(shown.place ?? null)}\n${shown.pinned?.by ?? ""}\n${JSON.stringify(shown.view ?? null)}`;
      if (!again && key === held) return;
      held = key;
      void report(shown).catch(() => {
        // Unheard: the next change or welcome sends it again.
        if (held === key) held = null;
      });
    };
    const front = `${base.card ?? ""}\n${base.visible}\n${record ? `${record.task}\n${record.tab}` : ""}`;
    const moved = front !== frontReported;
    frontReported = front;
    // A change of front is said at once; its place follows once the page has been read.
    if (!movesKept || (!base.card && !record) || moved) emit(base);
    if (!movesKept || (!base.card && !record)) return;
    const mine = ++sends;
    void placeToReport().then((place) => {
      if (mine !== sends) return;
      emit({ ...base, ...(place ? { place } : {}) });
    });
  };
  // A view knows from its home's welcome (docs/view.md, "What the cards there read"); the
  // first mate's own computer asks its own, which a command an earlier version started may run.
  const homeKeepsScreens = async (): Promise<boolean> => {
    const mac = get().thisMac;
    // A page's report carries fields only a home that lists `page-screens` reads.
    const need = isWebViewPage() ? PAGE_SCREENS : SCREENS;
    if (isView(mac)) return isWebViewPage() ? mac.pageScreens === true : mac.screens === true;
    return (await window.infinitary.app.healthcheck()).changes?.includes(need) ?? false;
  };
  const homeKeepsMoves = async (): Promise<{ moves: boolean; view: boolean }> => {
    const mac = get().thisMac;
    if (isView(mac)) return { moves: mac.screenMoves === true, view: mac.screenView === true };
    const changes = (await window.infinitary.app.healthcheck()).changes ?? [];
    return { moves: changes.includes(SCREEN_MOVES), view: changes.includes(SCREEN_VIEW) };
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
      const takes = keeps ? await homeKeepsMoves() : { moves: false, view: false };
      movesKept = takes.moves;
      viewKept = takes.view;
    } catch {
      keeps = false;
      movesKept = false;
      viewKept = false;
    }
    send(true);
  };
  // A place reports once a scroll settles, so a program waiting on screens hears the person read on.
  let scrolled: ReturnType<typeof setTimeout> | undefined;
  const onScroll = () => {
    if (!movesKept) return;
    clearTimeout(scrolled);
    scrolled = setTimeout(() => send(false), SCROLL_SETTLED_MS);
  };
  if (typeof document !== "undefined")
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  let stopPins = () => {};
  let ended = false;
  void import("./fork_screenMoves").then((moves) => {
    if (ended || typeof document === "undefined") return;
    stopPins = moves.startScreenPins();
  });
  const stopPinReports = onPinChange(() => send(false));
  const stopViewing = onCardViewMoved(() => send(false));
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
    ended = true;
    stopPins();
    stopPinReports();
    stopViewing();
    clearTimeout(scrolled);
    if (typeof document !== "undefined")
      document.removeEventListener("scroll", onScroll, { capture: true });
    if (typeof document !== "undefined")
      document.removeEventListener("visibilitychange", shownOrHidden);
  };
}
