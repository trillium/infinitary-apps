import { encodeMove, MOVE_WORDS, SCREEN_MOVE_COMMANDS } from "@shared/fork_screenMoves";
import type { CardView } from "@shared/fork_screenView";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { framePressed } from "../plugins/frames/fork_framePress";
import { answerScreenMove, startScreenPins } from "./fork_screenMoves";
import { pinnedNow, setPin, startPinGuard } from "./fork_screenPin";
import { placeOf, placeWith } from "./fork_screenPlace";
import { lendShownCardView } from "./fork_shownCardView";
import { answerWindowRun } from "./shellCommands";
import { useShellStore } from "./store";
import { card, resetShell } from "./storeTestKit";

// Source: FORK-1806 part screen-moves, the captain's ask: point at a card, say how far
// down it is, and keep it in front until the captain's own key, click or tap.

const RELEASE = card({ id: "card-release", status: "ready", title: "Choose the release window" }); // i18n-exempt: test data
const DEPLOY = card({ id: "card-deploy", status: "ready", title: "Deploy the docs site" }); // i18n-exempt: test data

const state = () => useShellStore.getState();
const show = (by: string, extra: Record<string, unknown>) =>
  answerScreenMove(
    SCREEN_MOVE_COMMANDS.show,
    encodeMove({ move: "show", by, ...extra } as Parameters<typeof encodeMove>[0]),
  );

let stopPins = () => {};

beforeEach(() => {
  // These tests run without a page: a document that takes listeners and a frame that draws at once.
  vi.stubGlobal("HTMLElement", class {});
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), { querySelector: () => null, querySelectorAll: () => [] }),
  );
  vi.stubGlobal("requestAnimationFrame", (draw: (at: number) => void) => {
    draw(0);
    return 0;
  });
  resetShell();
  setPin(null);
  stopPins = startScreenPins();
});
afterEach(() => {
  stopPins();
  vi.unstubAllGlobals();
  resetShell();
  setPin(null);
});

/** A scroller as the browser reports one: 600 px in view of 2,400 px. */
const scroller = (top: number) =>
  ({ scrollTop: top, clientHeight: 600, scrollHeight: 2400 }) as unknown as HTMLElement;

describe("how far down the front card is", () => {
  it("is the view's top and bottom as fractions of what it holds", () => {
    expect(placeOf(scroller(600))).toEqual({ top: 0.25, bottom: 0.5, at_end: false });
  });

  it("says at the end once the last of it is in view", () => {
    expect(placeOf(scroller(1800))).toEqual({ top: 0.75, bottom: 1, at_end: true });
  });

  it("reads a card that fits whole as its whole, at the end", () => {
    const short = { scrollTop: 0, clientHeight: 600, scrollHeight: 600 } as unknown as HTMLElement;
    expect(placeOf(short)).toEqual({ top: 0, bottom: 1, at_end: true });
  });

  it("names the heading in the upper third of the view", () => {
    const place = placeWith(scroller(600), [
      { text: "Why", fraction: 0 },
      { text: "Before", fraction: 0.3 },
    ]);
    expect(place.heading).toBe("Before");
  });
});

describe("showing a card, and pinning it", () => {
  it("brings an open card to the front and says it is shown", async () => {
    state().applyCards([RELEASE, DEPLOY]);
    const answer = await show("claude", { card: "card-deploy" });
    expect(answer).toMatchObject({ ran: true, message: MOVE_WORDS.shown });
    expect(state().cards[state().cardIndex]?.id).toBe("card-deploy");
  });

  it("refuses a card that is not open, as the caller's mistake", async () => {
    state().applyCards([RELEASE]);
    expect(await show("claude", { card: "card-gone" })).toMatchObject({
      ran: false,
      why: "unknown",
    });
  });

  it("refuses another program's show while a pin holds, naming who pinned it", async () => {
    state().applyCards([RELEASE, DEPLOY]);
    await show("kiosk", { card: "card-release", pin: true });
    expect(pinnedNow()).toEqual({ by: "kiosk" });
    expect(await show("claude", { card: "card-deploy" })).toEqual({
      ran: false,
      message: MOVE_WORDS.pinnedBy("kiosk"),
    });
    expect(state().cards[state().cardIndex]?.id).toBe("card-release");
  });

  it("lifts when the pinning program shows with pin false", async () => {
    state().applyCards([RELEASE, DEPLOY]);
    await show("kiosk", { card: "card-release", pin: true });
    await show("kiosk", { card: "card-deploy", pin: false });
    expect(pinnedNow()).toBeNull();
    // The guard does not put the old card back over the pinning program's own show.
    expect(state().cards[state().cardIndex]?.id).toBe("card-deploy");
  });

  it("moves with the pinning program's own show, which the guard keeps", async () => {
    state().applyCards([RELEASE, DEPLOY]);
    await show("kiosk", { card: "card-release", pin: true });
    await show("kiosk", { card: "card-deploy", pin: true });
    expect(state().cards[state().cardIndex]?.id).toBe("card-deploy");
    expect(pinnedNow()).toEqual({ by: "kiosk" });
  });

  it("holds the pin against another card taking the front", async () => {
    state().applyCards([RELEASE, DEPLOY]);
    await show("kiosk", { card: "card-release", pin: true });
    state().focusCard("card-deploy");
    expect(state().cards[state().cardIndex]?.id).toBe("card-release");
  });

  it("is no move when the command and its target disagree", async () => {
    expect(
      await answerScreenMove(SCREEN_MOVE_COMMANDS.scroll, encodeMove({ move: "place" })),
    ).toMatchObject({ ran: false, why: "unknown" });
  });
});

describe("a window run on a pinned screen", () => {
  it("is refused, naming who pinned it, when it moved the front and the pin put the place back", async () => {
    state().applyCards([RELEASE, DEPLOY]);
    await show("kiosk", { card: "card-release", pin: true });
    const answer = await answerWindowRun({
      kind: "run",
      command: "cards.go-to",
      target: "card-deploy",
    });
    expect(answer).toEqual({ ran: false, message: MOVE_WORDS.pinnedBy("kiosk") });
    expect(state().cards[state().cardIndex]?.id).toBe("card-release");
  });
});

describe("what lifts a pin", () => {
  // Each test starts its own guard; the suite's would put the card back first.
  beforeEach(() => stopPins());
  it("is the person's own key, click or tap, and not a program's synthetic event", () => {
    state().applyCards([RELEASE, DEPLOY]);
    const stop = startPinGuard(() => {});
    setPin({ by: "kiosk", card: "card-release" });
    document.dispatchEvent(new Event("keydown"));
    expect(pinnedNow()).toEqual({ by: "kiosk" });
    const press = new Event("pointerdown");
    Object.defineProperty(press, "isTrusted", { value: true });
    document.dispatchEvent(press);
    expect(pinnedNow()).toBeNull();
    stop();
  });

  it("is a key or click inside a card page's frame, which the shell's document never hears", () => {
    state().applyCards([RELEASE, DEPLOY]);
    const stop = startPinGuard(() => {});
    setPin({ by: "kiosk", card: "card-release" });
    framePressed();
    expect(pinnedNow()).toBeNull();
    stop();
  });

  it("is the pinned card closing", () => {
    state().applyCards([RELEASE, DEPLOY]);
    const stop = startPinGuard(() => {});
    setPin({ by: "kiosk", card: "card-release" });
    state().applyCards([DEPLOY]);
    expect(pinnedNow()).toBeNull();
    stop();
  });

  it("puts the pinned card back when another takes the front, once", () => {
    state().applyCards([RELEASE, DEPLOY]);
    const put: string[] = [];
    const stop = startPinGuard((pin) => put.push("card" in pin ? pin.card : pin.task));
    setPin({ by: "kiosk", card: "card-release" });
    state().focusCard("card-deploy");
    expect(put).toEqual(["card-release"]);
    stop();
  });
});

// Source: FORK-844, the captain's ask: "is it maximized? Is it not maximized? ... are you 50% down the
// card? Are you looking at the card and have a image maximized? ... For every single build", and "we can
// guide it from the MCP tools".
describe("sizing the shown card and opening its picture", () => {
  /** The stage's own side, as the card layer lends it: a chart with three pictures. */
  function stage(cardId: string) {
    const did: string[] = [];
    let view: CardView = { maximized: false, open: null };
    const takeBack = lendShownCardView(() => ({
      cardId,
      read: () => view,
      size: (maximized) => {
        did.push(maximized ? "maximize" : "restore");
        view = { ...view, maximized };
      },
      closeOpen: () => {
        did.push("close");
        view = { ...view, open: null };
      },
      openPicture: async (number) => {
        did.push(`picture ${number}`);
        if (number > 3) return false;
        view = { ...view, open: { kind: "picture", number, of: 3 } };
        return true;
      },
    }));
    return { did, takeBack };
  }

  it("sizes the card, then opens the picture over it, and answers how the card is viewed", async () => {
    state().applyCards([RELEASE, DEPLOY]);
    const { did, takeBack } = stage("card-deploy");
    const answer = await show("claude", { card: "card-deploy", maximized: true, picture: 2 });
    takeBack();
    expect(did).toEqual(["maximize", "picture 2"]);
    expect(answer).toMatchObject({
      ran: true,
      value: {
        front: { card: "card-deploy" },
        view: { maximized: true, open: { kind: "picture", number: 2, of: 3 } },
      },
    });
  });

  it("closes what is open for a null picture, and leaves the size as it was", async () => {
    state().applyCards([RELEASE]);
    const { did, takeBack } = stage("card-release");
    await show("claude", { card: "card-release", picture: 1 });
    const answer = await show("claude", { card: "card-release", picture: null });
    takeBack();
    expect(did).toEqual(["picture 1", "close"]);
    expect(answer).toMatchObject({ ran: true, value: { view: { maximized: false, open: null } } });
  });

  it("says in words that the card has no picture of that number", async () => {
    state().applyCards([RELEASE]);
    const { takeBack } = stage("card-release");
    const answer = await show("claude", { card: "card-release", picture: 9 });
    takeBack();
    expect(answer).toEqual({ ran: false, why: "unknown", message: MOVE_WORDS.noPicture(9) });
  });
});
