import type { FrontReport, FrontShows } from "@shared/viewFront";
import { readsViewFront } from "@shared/viewFront";
import { usePresence } from "../ambient/presence";
import { frameFocusNotice, lastWindowTouchAt, onWindowTouched } from "../cards/useSeenReport";
import { isHeldEntry, listRests, shownEntry } from "./stack";
import { type ShellState, useShellStore } from "./store";

/**
 * What this window shows, as the core's `inf:view:front` takes it
 * (docs/devices.md, "What is in front of the captain"): the stack's shown
 * entry, told apart the way the stack tells its entries apart. Settings and a
 * resting list show no entry.
 */
export function frontShows(
  state: Pick<ShellState, "view" | "cards" | "cardIndex" | "heldBackCardIds" | "records"> & {
    cardView: ShellState["cardView"];
    listOpen?: boolean;
  },
): FrontShows {
  if (state.view !== "home" || listRests(state)) return { kind: "nothing" };
  const entry = shownEntry(state);
  if (!entry) return { kind: "nothing" };
  if (entry.panelCard)
    return { kind: "panel", panel: entry.panelCard.panel, cardId: entry.panelCard.id };
  if (entry.conversation) return { kind: "conversation" };
  if (entry.pastCardId) return { kind: "past-card", cardId: entry.pastCardId };
  if (entry.recordTaskId)
    return { kind: "task", taskId: entry.recordTaskId, tab: entry.recordView ?? "info" };
  if (entry.browserTaskId) return { kind: "task", taskId: entry.browserTaskId, tab: "browser" };
  if (entry.crewmateTaskId) return { kind: "task", taskId: entry.crewmateTaskId, tab: "crewmate" };
  if (isHeldEntry(entry)) return { kind: "nothing" };
  return {
    kind: "card",
    cardId: entry.id,
    ...(entry.lifecycleId ? { lifecycleId: entry.lifecycleId } : {}),
    ...(entry.offerId ? { offerId: entry.offerId } : {}),
  };
}

/** What the page itself knows of its being in front and of someone being there. */
export type FrontPage = {
  inFront: () => boolean;
  here: () => boolean | null;
  touchedAt: () => number | null;
  /** Calls `changed` when focus, visibility or a touch moves and `left` as the page goes; returns its stop. */
  follow: (changed: () => void, left: () => void) => () => void;
};

export const windowPage: FrontPage = {
  inFront: () => document.visibilityState === "visible" && document.hasFocus(),
  here: () => {
    const { away, watched } = usePresence.getState();
    return watched ? !away : null;
  },
  touchedAt: lastWindowTouchAt,
  follow: (changed, left) => {
    const stopTouches = onWindowTouched(changed);
    window.addEventListener("focus", changed);
    window.addEventListener("blur", changed);
    document.addEventListener("visibilitychange", changed);
    window.addEventListener("pagehide", left);
    // Focus moving into or out of a card's frame passes the page by; the frame says so itself.
    const notice = (event: MessageEvent) => {
      if (frameFocusNotice(event)) changed();
    };
    window.addEventListener("message", notice);
    return () => {
      window.removeEventListener("message", notice);
      stopTouches();
      window.removeEventListener("focus", changed);
      window.removeEventListener("blur", changed);
      document.removeEventListener("visibilitychange", changed);
      window.removeEventListener("pagehide", left);
    };
  },
};

/** A touch moves a report at most this often, so a moving pointer sends a few a minute. */
export const TOUCH_REPORT_EVERY_MS = 10_000;

const SETTLE_MS = 50;

const contactOf = (mac: ShellState["thisMac"]) => (mac?.role === "view" ? mac.contact : undefined);

type Home = { changes?: readonly string[] };

export type FrontReporter = {
  stop: () => void;
  /** Says at once that this page is not in front; resolves when the report is sent or cannot be. */
  leave: () => Promise<void>;
};

/**
 * Sends `inf:view:front` whenever what the window shows, whether it is in
 * front, whether someone is there or a touch changes (docs/devices.md, "What
 * is in front of the captain"): once to a home that lists `view-front`, again
 * at each reconnect, and never twice the same. Returns its stop.
 */
export function startFrontReport(options: {
  via: "window" | "panel";
  source: string;
  send: (report: FrontReport) => Promise<unknown>;
  home: () => Promise<Home>;
  page?: FrontPage;
  now?: () => number;
}): FrontReporter {
  const page = options.page ?? windowPage;
  const now = options.now ?? Date.now;
  let last: string | undefined;
  let lastTouched: number | null = null;
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A touch's wait is the only one a real change may replace.
  let touchWait = false;
  let reads: boolean | undefined;
  let reading: Promise<boolean> | undefined;
  let stopped = false;
  let leaving = false;
  let sentOnce = false;

  const homeReads = (): Promise<boolean> => {
    if (reads !== undefined) return Promise.resolve(reads);
    reading ??= options.home().then(
      (home) => {
        reads = readsViewFront(home.changes);
        return reads;
      },
      () => {
        reading = undefined;
        return false;
      },
    );
    return reading;
  };

  const reachable = (): boolean => {
    const mac = useShellStore.getState().thisMac;
    return mac?.role !== "view" || mac.contact === "in-reach";
  };

  const settle = (ms: number, touch = false) => {
    if (stopped) return;
    if (timer !== undefined) {
      if (!(touchWait && !touch)) return;
      clearTimeout(timer);
    }
    touchWait = touch;
    timer = setTimeout(() => void flush(), ms);
  };

  const flush = async () => {
    timer = undefined;
    touchWait = false;
    if (stopped || !reachable() || !(await homeReads()) || stopped) return;
    const touchedAt = page.touchedAt();
    const report: FrontReport = {
      shows: frontShows(useShellStore.getState()),
      inFront: leaving ? false : page.inFront(),
      here: page.here(),
      touchedAt,
      via: options.via,
      source: options.source,
    };
    const { touchedAt: _, ...rest } = report;
    const key = JSON.stringify(rest);
    if (key === last) {
      if (touchedAt === lastTouched) return;
      // A touch alone moves a report at most once in `TOUCH_REPORT_EVERY_MS`.
      const wait = TOUCH_REPORT_EVERY_MS - (now() - lastSentAt);
      if (wait > 0) return settle(wait, true);
    }
    last = key;
    lastTouched = touchedAt;
    lastSentAt = now();
    sentOnce = true;
    await options.send(report).catch(() => {
      // A report that did not arrive is sent again with the next change.
      last = undefined;
    });
  };

  const schedule = () => settle(SETTLE_MS);
  const leave = (): Promise<void> => {
    leaving = true;
    clearTimeout(timer);
    timer = undefined;
    return flush();
  };

  const stops = [
    useShellStore.subscribe((state, before) => {
      if (contactOf(state.thisMac) !== contactOf(before.thisMac)) {
        // A home met again keeps no row of this window, and may be another build.
        last = undefined;
        reads = undefined;
        reading = undefined;
      }
      schedule();
    }),
    usePresence.subscribe(schedule),
    page.follow(schedule, () => void leave()),
  ];
  schedule();

  return {
    leave,
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      for (const stop of stops) stop();
      // A page that stops while its window lives on (App remounted under a new language)
      // must not leave its last word outranking the page that replaces it.
      if (sentOnce) {
        void options
          .send({
            shows: { kind: "nothing" },
            inFront: false,
            here: false,
            touchedAt: null,
            via: options.via,
            source: options.source,
            gone: true,
          })
          .catch(() => {});
      }
    },
  };
}
