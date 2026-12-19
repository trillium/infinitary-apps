import type { Card } from "@shared/cards";
import type { ThisMac } from "@shared/devices";
import {
  type CardView,
  type CardViewAsk,
  SCREEN_VIEW,
  SCREENS,
  type ScreenShow,
  type ScreenShown,
} from "@shared/screens";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followScreenShow, frontCardOf, startScreenReport } from "./screenReport";
import { cardViewMoved, lendShownCardView } from "./shownCardView";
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
  function windowOver(changes: string[]) {
    const reported: ScreenShown[] = [];
    let hear: (show: ScreenShow) => void = () => {};
    const kept = new Map([["infinitary.screenId", "window-kept"]]);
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

  /** The stage as the card layer lends it: the card it has drawn at rest, how it views it, and each ask it was given. */
  function stage() {
    const at: { drawn: string | null; view: CardView; asks: [string, CardViewAsk][] } = {
      drawn: null,
      view: { maximized: false, scroll: 0, open: null },
      asks: [],
    };
    const takeBack = lendShownCardView(() => {
      const cardId = at.drawn;
      return cardId === null
        ? null
        : { cardId, read: () => at.view, view: (ask) => void at.asks.push([cardId, ask]) };
    });
    return { at, takeBack };
  }

  // Intent (FORK-844, the captain's ask): a program reads whether the card is maximized, how far down it is and the
  // picture opened, and sets them.
  it("says how it views its front card each time that moves, and nothing of it to a first mate that cannot read it", async () => {
    const { at, takeBack } = stage();
    try {
      const { reported } = windowOver([SCREENS, SCREEN_VIEW]);
      await settle();
      const front = { screen: "window-kept", card: "card-release", visible: true };
      // Not drawn at rest yet: no view is known.
      expect(reported).toEqual([{ ...front, view: null }]);
      at.drawn = "card-release";
      cardViewMoved();
      expect(reported.at(-1)).toEqual({ ...front, view: at.view });
      const sent = reported.length;
      cardViewMoved();
      expect(reported).toHaveLength(sent);
      at.view = { maximized: true, scroll: 0.5, open: { kind: "picture", number: 2, of: 3 } };
      cardViewMoved();
      expect(reported.at(-1)).toEqual({ ...front, view: at.view });
      stop?.();

      const older = windowOver([SCREENS]);
      await settle();
      cardViewMoved();
      expect(older.reported).toEqual([front]);
    } finally {
      takeBack();
    }
  });

  it("views the card as asked once the stage has drawn it, and drops an ask another card came before", async () => {
    const { at, takeBack } = stage();
    try {
      const { hear } = windowOver([SCREENS, SCREEN_VIEW]);
      await settle();
      at.drawn = "card-release";
      const half: CardViewAsk = { maximized: true, scroll: 0.5 };
      hear({ card: "card-deploy", screen: "window-kept", view: half });
      await settle();
      expect(frontCardOf(state())).toBe("card-deploy");
      expect(at.asks).toEqual([]);
      at.drawn = "card-deploy";
      cardViewMoved();
      expect(at.asks).toEqual([["card-deploy", half]]);

      at.drawn = null;
      hear({ card: "card-release", screen: "window-kept", view: { picture: 1 } });
      await settle();
      state().focusCard("card-deploy");
      at.drawn = "card-deploy";
      cardViewMoved();
      at.drawn = "card-release";
      cardViewMoved();
      expect(at.asks).toHaveLength(1);
    } finally {
      takeBack();
    }
  });

  it("tells a first mate that keeps no screens nothing", async () => {
    const { reported } = windowOver([]);
    await settle();
    state().focusCard("card-deploy");
    await settle();
    expect(reported).toEqual([]);
  });
});
