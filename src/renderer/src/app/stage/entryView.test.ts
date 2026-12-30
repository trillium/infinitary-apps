import type { Card, CardMessage, PastCard } from "@shared/cards";
import { endedLineOf } from "@shared/endedCard";
import { SMALLEST_WINDOW } from "@shared/smallestWindow";
import { describe, expect, it } from "vitest";
import { centeredRailsWidth } from "../../cards/cardGeometry";
import type { PastRead } from "../../cards/PastCard";
import type { ShellLayout } from "../shellLayout";
import { entryView, type PanelsBack, panelsBack, type ViewFacts } from "./entryView";

/**
 * What the shown entry gives up when a panel is asked into sight over it
 * (INF-3707: Find a task beside a wide card in the default 1200px window
 * opened the Tasks dock, the card folded the docks away, and the search's
 * caret went to the main message). The moves are the Show panels edge tabs'
 * (docs/card-authoring.md): the thread collapses, then the card returns to
 * regular, only as far as the docks need, and nothing where they cannot help.
 */

/** The Tasks dock expanded on the right rail, `max(300px, 20vw)` wide (design/styles.css). */
function tasksDocked(windowWidth: number): ShellLayout {
  const right = Math.max(300, 0.2 * windowWidth);
  const railsWidth = centeredRailsWidth(0, right);
  return { windowWidth, left: 0, right, railsWidth, panelsWidth: railsWidth };
}

/** A crewmate's card, as the host emits it: its width from the body's facts. */
function crewCard(width: Card["width"], extra: Partial<Card> = {}): Card {
  return {
    id: "card-costs",
    taskId: "task-costs",
    author: "crewmate",
    priority: 10,
    title: "What each model costs per turn", // i18n-exempt: not shown, test data
    meta: "crewmate",
    body: "<table><tr><th>Model</th><th>Per turn</th></tr><tr><td>Large</td><td>0.61</td></tr></table>",
    actions: [],
    status: "ready",
    createdAt: 1_765_000_000_000,
    ...(width ? { width } : {}),
    ...extra,
  };
}

/** The captain's reply on it, which opens its thread beside it. */
const REPLY: CardMessage = {
  id: 1,
  cardId: "card-costs",
  who: "captain",
  text: "Which one do I use for reviews?", // i18n-exempt: not shown, test data
  at: 1_765_000_060_000,
};

function factsAt(layout: ShellLayout, thread: boolean): ViewFacts {
  return {
    layout,
    threads: thread ? { "card-costs": [REPLY] } : {},
    closedThreadIds: [],
    cardDrags: {},
    defaultCardSize: "usual",
  };
}

function givenUp(card: Card, layout: ShellLayout, thread: boolean, maximized = false) {
  const facts = factsAt(layout, thread);
  return panelsBack(card, undefined, facts, entryView(card, undefined, facts, maximized));
}

describe("what the shown entry gives up for a panel asked into sight", () => {
  it("a wide card beside the Tasks dock in the default window returns to regular", () => {
    const expected: PanelsBack = { thread: false, regular: true };
    expect(givenUp(crewCard("wide"), tasksDocked(1200), false)).toEqual(expected);
  });

  it("a card with its thread open collapses the thread and keeps its width", () => {
    const expected: PanelsBack = { thread: true, regular: false };
    expect(givenUp(crewCard("regular"), tasksDocked(1200), true)).toEqual(expected);
  });

  it("a wide card with its thread open gives up both", () => {
    const expected: PanelsBack = { thread: true, regular: true };
    expect(givenUp(crewCard("wide"), tasksDocked(1200), true)).toEqual(expected);
  });

  it("gives up nothing where the docks do not fold", () => {
    const noDock: ShellLayout = {
      windowWidth: 1200,
      left: 0,
      right: 0,
      railsWidth: 0,
      panelsWidth: 0,
    };
    expect(givenUp(crewCard("wide"), noDock, false)).toBeNull();
  });

  it("gives up nothing in the smallest window, where even a regular card folds the docks", () => {
    const smallest = tasksDocked(SMALLEST_WINDOW.width);
    expect(givenUp(crewCard("wide"), smallest, false)).toBeNull();
    expect(givenUp(crewCard("regular"), smallest, true)).toBeNull();
  });

  it("gives up nothing while the card is maximized", () => {
    expect(givenUp(crewCard("wide"), tasksDocked(1200), false, true)).toBeNull();
  });

  it("an ended card keeps its thread, so it gives up nothing", () => {
    const reason = "The costs moved to the settings screen."; // i18n-exempt: not shown, test data
    const ended = crewCard("regular", {
      ended: {
        by: "crewmate",
        reason,
        at: 1_765_000_120_000,
        ...endedLineOf("crewmate", reason),
      },
    });
    expect(givenUp(ended, tasksDocked(1200), true)).toBeNull();
  });
});

// FORK-1519's approved plan, part chat-beside: a maximized card that takes
// replies opens its thread column before any message while it keeps 800 px
// beside the thread, until the captain collapses it.
describe("a maximized card's thread before any message", () => {
  const layout = (windowWidth: number): ShellLayout => ({
    windowWidth,
    left: 0,
    right: 0,
    railsWidth: 0,
    panelsWidth: 0,
  });
  const facts = (windowWidth: number, extra: Partial<ViewFacts> = {}): ViewFacts => ({
    ...factsAt(layout(windowWidth), false),
    chatBesideWideCards: true,
    ...extra,
  });
  const view = (windowWidth: number, extra: Partial<ViewFacts> = {}, card = crewCard("wide")) =>
    entryView(card, undefined, facts(windowWidth, extra), true);

  it("opens beside the card at 1,192 px and not at 1,191 px", () => {
    const wide = view(1192);
    expect(wide).toMatchObject({ threadOpen: true, home: "beside", card: 800, thread: 360 });
    expect(wide.sideThread).toBe(true);
    expect(view(1191)).toMatchObject({ threadOpen: false, home: "none" });
  });

  it("counts the panels a maximized card keeps beside it, not the create-your-own-panel slot", () => {
    // The slot asks for rail room an ordinary card gives it; a maximized card covers it.
    const slot = { ...layout(1192), left: 200, railsWidth: 400 };
    expect(view(1192, { layout: slot })).toMatchObject({ threadOpen: true, card: 800 });
    // A docked panel stays beside a maximized card: 1,600 - 410 leave 798 px beside the thread.
    const docked = { ...layout(1600), right: 205, railsWidth: 410, panelsWidth: 410 };
    expect(view(1600, { layout: docked })).toMatchObject({ threadOpen: false, home: "none" });
    expect(view(1600, { layout: { ...docked, panelsWidth: 400 } })).toMatchObject({
      threadOpen: true,
      card: 808,
    });
  });

  it("keeps the foot field once the captain collapsed it, and still offers to open it", () => {
    const collapsed = view(1400, { closedThreadIds: ["card-costs"] });
    expect(collapsed).toMatchObject({ threadOpen: false, collapsed: false, sideThread: true });
  });

  it("leaves a card with messages as it was and the switch off as it was", () => {
    expect(
      view(1400, { threads: { "card-costs": [REPLY] }, closedThreadIds: ["card-costs"] }),
    ).toMatchObject({ threadOpen: false, collapsed: true });
    expect(view(1400, { chatBesideWideCards: false })).toMatchObject({ threadOpen: false });
    expect(view(1400, { threads: { "card-costs": [REPLY] } }).sideThread).toBeUndefined();
  });

  it("leaves a card that is not maximized and a card that takes no replies alone", () => {
    expect(entryView(crewCard("wide"), undefined, facts(1400), false).threadOpen).toBe(false);
    const asks = crewCard("wide", { author: "firstmate", taskId: undefined, replies: false });
    expect(view(1400, {}, asks).threadOpen).toBe(false);
  });

  it("leaves a past card, a task browser's request and a crew column to their own placement", () => {
    const past: PastRead = {
      state: "ready",
      card: {
        id: "card-costs",
        author: "crewmate",
        title: "What each model costs per turn", // i18n-exempt: not shown, test data
        meta: "crewmate",
        body: "<p>Large 0.61</p>",
        actions: [],
        messages: [],
      } as unknown as PastCard,
    };
    const pastView = entryView(crewCard("wide"), past, facts(1400), true);
    expect(pastView.sideThread).toBeUndefined();
    expect(pastView.threadOpen).toBe(false);
    const crew = entryView(
      { ...crewCard("wide"), browserTaskId: "web-2" },
      undefined,
      facts(1400),
      true,
    );
    expect(crew.sideThread).toBeUndefined();
    expect(crew.crewColumn).toBe(true);
    const asking = crewCard("wide", {
      id: "card-takeover",
      attachment: { kind: "browser", handoff: true, taskId: "web-2" },
    } as Partial<Card>);
    const request = entryView(
      { ...crewCard("wide"), id: "web-view", browserTaskId: "web-2" },
      undefined,
      facts(1400, { cards: [asking] }),
      true,
    );
    expect(request.request).toBeDefined();
    expect(request.sideThread).toBeUndefined();
  });
});
