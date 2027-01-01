import type { Card } from "@shared/cards";
import type { ThisMac } from "@shared/devices";
import { type CardView, SCREEN_VIEW } from "@shared/fork_screenView";
import { PAGE_SCREENS, SCREENS, type ScreenShow, type ScreenShown } from "@shared/screens";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cardViewMoved, lendShownCardView } from "./fork_shownCardView";
import {
  followScreenShow,
  frontCardOf,
  frontRecordOf,
  screenIdOfWindow,
  startScreenReport,
} from "./screenReport";
import { useShellStore } from "./store";
import { card, resetShell, settle } from "./storeTestKit";

// Intent (FORK-403, the captain's ask): a program knows which card is in
// front on each screen, can bring a card to the front, and its press on a
// card's choice is drawn on every screen that shows the card.

const RELEASE = card({
  id: "card-release",
  status: "ready",
  title: "Choose the release window", // i18n-exempt: not shown, test data
  actions: [
    { id: "hold", label: "Hold the release" }, // i18n-exempt: not shown, test data
    { id: "morning", label: "Tomorrow morning", default: true }, // i18n-exempt: not shown, test data
  ],
});
const DEPLOY = card({
  id: "card-deploy",
  status: "ready",
  title: "Deploy the docs site", // i18n-exempt: not shown, test data
  actions: [{ id: "deploy", label: "Deploy", default: true }], // i18n-exempt: not shown, test data
});
const HOME = { role: "home", left: null } as unknown as ThisMac;

const state = () => useShellStore.getState();
const follow = (screen: string, show: ScreenShow) =>
  followScreenShow(state, useShellStore.setState, screen, show);

// A report loads the moves as it starts and waits for no one: a file that ended first failed on a load still under way.
beforeAll(() => import("./fork_screenMoves"));
beforeEach(resetShell);
afterEach(() => {
  vi.unstubAllGlobals();
  resetShell();
});

describe("the card a window shows in front", () => {
  it("is the open card the stack shows, and none while the list, a task's record or Settings is in front", () => {
    state().applyCards([RELEASE, DEPLOY]);
    expect(frontCardOf(state())).toBe("card-release");
    state().focusCard("card-deploy");
    expect(frontCardOf(state())).toBe("card-deploy");

    useShellStore.setState({ cardView: "list", listOpen: false });
    expect(frontCardOf(state())).toBeNull();
    useShellStore.setState({ cardView: "stack" });

    state().openRecord("task-1");
    expect(frontCardOf(state())).toBeNull();
    state().closeTaskRecord("task-1");

    state().focusCard("card-deploy");
    state().setView("settings");
    expect(frontCardOf(state())).toBeNull();
  });
});

describe("what a program asks of a window", () => {
  it("brings the card it names to the front of the screen it names, and only that screen", async () => {
    vi.stubGlobal("window", { infinitary: { cards: { list: async () => [RELEASE, DEPLOY] } } });
    state().applyCards([RELEASE, DEPLOY]);

    follow("window-a", { card: "card-deploy", screen: "window-b" });
    await settle();
    expect(frontCardOf(state())).toBe("card-release");

    state().setView("settings");
    follow("window-a", { card: "card-deploy", screen: "window-a" });
    await settle();
    expect(state().view).toBe("home");
    expect(frontCardOf(state())).toBe("card-deploy");
  });

  it("draws its press on the card's button until that press ends or the card leaves", () => {
    state().applyCards([RELEASE, DEPLOY]);
    follow("window-a", { card: "card-release", press: "morning" });
    expect(state().programPresses).toEqual({ "card-release": "morning" });

    // Another press's end leaves this one drawn.
    follow("window-a", { card: "card-release", release: "hold" });
    expect(state().programPresses).toEqual({ "card-release": "morning" });
    follow("window-a", { card: "card-release", release: "morning" });
    expect(state().programPresses).toEqual({});

    // A card this window does not hold has no button to draw.
    follow("window-a", { card: "card-elsewhere", press: "go" });
    expect(state().programPresses).toEqual({});

    follow("window-a", { card: "card-release", press: "morning" });
    state().applyCards([DEPLOY]);
    expect(state().programPresses).toEqual({});
  });
});

describe("a window's report of its front card", () => {
  let stop: (() => void) | null = null;
  afterEach(() => {
    stop?.();
    stop = null;
  });

  /** This window over a first mate whose computer lists `changes`, its screen kept as `window-kept`. */
  function windowOver(changes: string[], asPage = false, seeded = true) {
    if (asPage) {
      vi.stubGlobal("HTMLElement", class {});
      vi.stubGlobal("document", {
        documentElement: { hasAttribute: () => true },
        visibilityState: "visible",
        addEventListener: () => {},
        removeEventListener: () => {},
        activeElement: null,
      });
    }
    const reported: ScreenShown[] = [];
    let hear: (show: ScreenShow) => void = () => {};
    const kept = new Map<string, string>();
    if (seeded) kept.set("infinitary.screenId", "window-kept");
    if (seeded && asPage) kept.set("infinitary.pageScreenId", "page-kept");
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
    });
    vi.stubGlobal("window", {
      infinitary: {
        app: { healthcheck: async () => ({ changes }) },
        cards: {
          list: async (): Promise<Card[]> => [RELEASE, DEPLOY],
          screenShown: async (shown: ScreenShown) => {
            reported.push(shown);
            return { ok: true as const };
          },
          onScreenShow: (listener: (show: ScreenShow) => void) => {
            hear = listener;
            return () => {};
          },
        },
      },
    });
    useShellStore.setState({ thisMac: HOME });
    state().applyCards([RELEASE, DEPLOY]);
    useShellStore.setState({ cardsSnapshotLoaded: true });
    stop = startScreenReport(state, useShellStore.setState, useShellStore.subscribe);
    return { reported, hear: (show: ScreenShow) => hear(show) };
  }

  it("tells a first mate that keeps screens, under this window's kept screen, each time the front card moves", async () => {
    const { reported, hear } = windowOver([SCREENS]);
    await settle();
    expect(reported).toEqual([{ screen: "window-kept", card: "card-release", visible: true }]);

    state().focusCard("card-deploy");
    expect(reported.at(-1)).toEqual({ screen: "window-kept", card: "card-deploy", visible: true });

    // A change that leaves the front card where it is sends nothing.
    const sent = reported.length;
    useShellStore.setState({ replyDrafts: { "card-deploy": "Ship it after lunch" } });
    expect(reported).toHaveLength(sent);

    hear({ card: "card-release", screen: "window-kept" });
    await settle();
    expect(reported.at(-1)).toEqual({ screen: "window-kept", card: "card-release", visible: true });

    state().setView("settings");
    expect(reported.at(-1)).toEqual({ screen: "window-kept", card: null, visible: true });
  });

  // Review of FORK-403: a press's release sent while the link was down is never sent again, so a
  // press drawn then would leave the card's other buttons waiting until the card leaves.
  it("ends a press still drawn when the link to the first mate comes back", async () => {
    const { hear } = windowOver([SCREENS]);
    await settle();
    hear({ card: "card-release", press: "morning" });
    expect(state().programPresses).toEqual({ "card-release": "morning" });
    useShellStore.setState({ thisMac: { ...HOME, linkBack: 1 } as ThisMac });
    await settle();
    expect(state().programPresses).toEqual({});
  });

  it("tells a first mate that keeps no screens nothing", async () => {
    const { reported } = windowOver([]);
    await settle();
    state().focusCard("card-deploy");
    await settle();
    expect(reported).toEqual([]);
  });

  // Intent (FORK-844, the captain's ask): "is it maximized? ... have a image maximized? All that information should be in there."
  describe("how it views that card", () => {
    let takeBack: (() => void) | null = null;
    afterEach(() => {
      takeBack?.();
      takeBack = null;
    });
    const viewed = (cardId: string, view: CardView) => {
      takeBack = lendShownCardView(() => ({
        cardId,
        read: () => view,
        size: () => {},
        closeOpen: () => {},
        openPicture: async () => false,
      }));
      cardViewMoved();
    };
    const opened: CardView = { maximized: true, open: { kind: "picture", number: 2, of: 3 } };

    it("is told with the card each time it changes, and null for a card not drawn yet", async () => {
      const { reported } = windowOver([SCREENS, SCREEN_VIEW]);
      await settle();
      const shown = { screen: "window-kept", card: "card-release", visible: true };
      expect(reported).toEqual([{ ...shown, view: null }]);

      viewed("card-release", opened);
      expect(reported.at(-1)).toEqual({ ...shown, view: opened });
      const sent = reported.length;
      cardViewMoved();
      expect(reported).toHaveLength(sent);

      // The view lent is another card's while the next one is drawn.
      state().focusCard("card-deploy");
      expect(reported.at(-1)).toEqual({ ...shown, card: "card-deploy", view: null });
    });

    it("is never told to a first mate from before it, which would refuse the report", async () => {
      const { reported } = windowOver([SCREENS]);
      await settle();
      viewed("card-release", opened);
      expect(reported).toEqual([{ screen: "window-kept", card: "card-release", visible: true }]);
    });
  });

  it("reports under its own page- id as a browser with the record in front, once the first mate lists page-screens", async () => {
    const { reported } = windowOver([SCREENS, PAGE_SCREENS], true);
    await settle();
    expect(reported).toEqual([
      { screen: "page-kept", card: "card-release", visible: true, kind: "browser" },
    ]);
    state().openRecord("task-1");
    expect(reported.at(-1)).toEqual({
      screen: "page-kept",
      card: null,
      visible: true,
      kind: "browser",
      record: { task: "task-1", tab: "info" },
    });
  });

  it("mints a page- id for a new page and keeps it for the reload", async () => {
    const page = windowOver([SCREENS, PAGE_SCREENS], true, false);
    await settle();
    expect(page.reported[0]?.screen).toMatch(/^page-.+/);
    expect(screenIdOfWindow()).toBe(page.reported[0]?.screen);
  });

  it("mints a window- id for a new window", async () => {
    const shown = windowOver([SCREENS, PAGE_SCREENS], false, false);
    await settle();
    expect(shown.reported[0]?.screen).toMatch(/^window-.+/);
  });

  it("tells a first mate that lists screens but not page-screens nothing", async () => {
    const { reported } = windowOver([SCREENS], true);
    await settle();
    expect(reported).toEqual([]);
  });
});

// Source: FORK-1806 part page-screens: a web view page is a screen of its own, `page-<id>`, that
// reports the task record in front with its tab, only to a first mate that lists `page-screens`.
describe("a web view page's screen", () => {
  it("names the task record in front and its tab, and none for a card or Settings", () => {
    state().applyCards([RELEASE]);
    expect(frontRecordOf(state())).toBeNull();
    state().openRecord("task-1");
    expect(frontRecordOf(state())).toEqual({ task: "task-1", tab: "info" });
    expect(frontCardOf(state())).toBeNull();
    state().closeTaskRecord("task-1");
    state().setView("settings");
    expect(frontRecordOf(state())).toBeNull();
  });
});
