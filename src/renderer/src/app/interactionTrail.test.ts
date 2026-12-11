import type { TrailTarget, TrailWindowState } from "@shared/interactionTrail";
import type { TrailPress } from "@shared/windowApi";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_PLUGIN_ID } from "../plugins/builtin/manifest";
import { traceFrameAction, windowMoved, windowState } from "./interactionTrail";
import { useShellStore } from "./store";
import { card, resetShell } from "./storeTestKit";
import type { TrailElement } from "./trailElement";

/**
 * The window page's half of the interaction trail (the captain's build
 * request: an event per click, its handler, its outcome, and whether the
 * target card exists). The motivating press is Show the card on the Tasks
 * board for a Waiting-on-you card the window may not hold.
 */

/** A node as the change check reads it: an element whose `closest` finds the reminder around it. */
function node(attributes: Record<string, string>, around?: Node): Node {
  const own = {
    nodeType: 1,
    closest: (selector: string): unknown => {
      const name = /^\[([\w-]+)\]$/.exec(selector)?.[1] ?? "";
      if (name in attributes) return own;
      return around
        ? (around as unknown as { closest: (s: string) => unknown }).closest(selector)
        : null;
    },
  };
  return own as unknown as Node;
}

const TEXT = { nodeType: 3 } as unknown as Node;
const BODY = node({});
/** The key reminder as `KeyReminder.tsx` draws it, and the label inside it. */
const REMINDER = node({ "data-key-reminder": "board.show-card" }, BODY);
const REMINDER_LABEL = node({ "data-key-reminder-label": "" }, REMINDER);
const MENU = node({ role: "menu" }, BODY);

const record = (target: Node, added: Node[], removed: Node[] = []) => ({
  target,
  addedNodes: added as unknown as NodeList,
  removedNodes: removed as unknown as NodeList,
});

describe("what counts as the window changing after a press", () => {
  // A fixed bug: the key reminder a click on any control with a key brings up
  // made a press that did nothing read as one that changed the window.
  it("leaves out the key reminder coming, going and redrawn", () => {
    expect(windowMoved([record(BODY, [REMINDER])])).toBe(false);
    expect(windowMoved([record(BODY, [], [REMINDER])])).toBe(false);
    expect(windowMoved([record(REMINDER, [REMINDER_LABEL])])).toBe(false);
  });

  it("counts a menu that opened, beside the reminder, and never words alone", () => {
    expect(windowMoved([record(BODY, [REMINDER]), record(BODY, [MENU])])).toBe(true);
    expect(windowMoved([record(BODY, [TEXT])])).toBe(false);
  });
});

/** A task record's body frame, in the stage entry the stack holds it under (`record:<task>`). */
function recordBodyFrame(entry: string): TrailElement {
  const own: TrailElement = {
    tagName: "IFRAME",
    getAttribute: () => null,
    getAttributeNames: () => [],
    closest: (selector) => (selector.includes("[data-stage-entry-id]") ? stageEntry : null),
  };
  const stageEntry: TrailElement = {
    tagName: "DIV",
    getAttribute: (name) => (name === "data-stage-entry-id" ? entry : null),
    getAttributeNames: () => ["data-stage-entry-id"],
    closest: () => null,
  };
  return own;
}

const PRESS = "5d1c9e07a24b3f68";
const CARD_BODY_PRESS = "e0f4a7b2c9d13856";

/** The bridge's trail as `src/preload/trail.ts` gives it, with what the page told it kept. */
function bridgeTrail(pressing: string | null) {
  const begun: TrailPress[] = [];
  const steps: Array<{
    id: string;
    action: string;
    target?: TrailTarget;
    state?: TrailWindowState;
  }> = [];
  const trail = {
    kept: true,
    begin: (press: TrailPress) => {
      begun.push(press);
      return CARD_BODY_PRESS;
    },
    pressing: () => pressing,
    settle: () => {},
    frameStep: (id: string, action: string, target?: TrailTarget, state?: TrailWindowState) => {
      steps.push({ id, action, ...(target ? { target } : {}), ...(state ? { state } : {}) });
      return `${id}:${steps.length}`;
    },
    frameDone: () => {},
    error: () => {},
  };
  vi.stubGlobal("window", { infinitary: { trail }, setTimeout: () => 0 });
  return { begun, steps };
}

describe("a frame's action and the press it belongs to", () => {
  beforeEach(resetShell);
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // A fixed bug: the board's peek on each tile hover began a press of its own,
  // claimed the window's requests for a second and read the first mate's cards.
  it("records nothing for a panel's peek that no press came before", async () => {
    const { begun, steps } = bridgeTrail(null);
    const answer = await traceFrameAction(
      null,
      BUILTIN_PLUGIN_ID,
      "point.peekTask",
      { taskId: "FORK-104" },
      () => true,
    );
    expect(answer).toBe(true);
    expect(begun).toEqual([]);
    expect(steps).toEqual([]);
  });

  it("begins a press for a card body's own action, since its frame names no click", async () => {
    const { begun, steps } = bridgeTrail(null);
    await traceFrameAction(null, "host", "approve", undefined, () => undefined);
    expect(begun).toEqual([
      expect.objectContaining({ via: "frame", element: "frame-action[action=approve]" }),
    ]);
    expect(steps).toEqual([{ id: CARD_BODY_PRESS, action: "approve", target: {} }]);
  });

  // Fixed bugs: opening a card from a task record's Cards tab went unrecorded,
  // since the record's body names no click of its own, and then named no card.
  // Items 1 and 7: the card id, and whether the target card exists.
  it("begins a press naming the card a task record's body opens and whether the window holds it", async () => {
    const { begun, steps } = bridgeTrail(null);
    await traceFrameAction(null, BUILTIN_PLUGIN_ID, "open-card", { id: "c-81d2" }, () => undefined);
    expect(begun).toEqual([
      expect.objectContaining({
        via: "frame",
        element: "frame-action[action=open-card]",
        card: "c-81d2",
        state: expect.objectContaining({ target: "not-in-window" }),
      }),
    ]);
    expect(steps).toEqual([
      { id: CARD_BODY_PRESS, action: "open-card", target: { card: "c-81d2" } },
    ]);
  });

  // A fixed bug: in a real task record the record itself holds the task, so
  // the answer read in-window whatever card the press opened.
  it("answers for the card a record's press opens, not the task whose record it sits in", async () => {
    useShellStore.setState({ records: [{ taskId: "FORK-104" }] });
    const { begun } = bridgeTrail(null);
    await traceFrameAction(
      recordBodyFrame("record:FORK-104"),
      BUILTIN_PLUGIN_ID,
      "open-card",
      { id: "c-81d2" },
      () => undefined,
    );
    expect(begun).toEqual([
      expect.objectContaining({
        task: "FORK-104",
        card: "c-81d2",
        state: expect.objectContaining({ target: "not-in-window" }),
      }),
    ]);
  });

  it("records nothing for a record body's disclosure toggle that no press came before", async () => {
    const { begun, steps } = bridgeTrail(null);
    await traceFrameAction(
      null,
      BUILTIN_PLUGIN_ID,
      "record-sections",
      { open: ["goal"] },
      () => undefined,
    );
    expect(begun).toEqual([]);
    expect(steps).toEqual([]);
  });

  // Item 7: whether the target card exists. A press on the board knows only
  // the panel around it; the card comes with the action it raises.
  it("says Show the card's card is not in the window when the window holds no such card", async () => {
    useShellStore.setState({
      cards: [card({ id: "c-0aa3", status: "ready", taskId: "FORK-77" })],
    });
    const { steps } = bridgeTrail(PRESS);
    await traceFrameAction(null, "tasks", "point.showCard", { cardId: "c-81d2" }, () => false);
    expect(steps).toEqual([
      {
        id: PRESS,
        action: "point.showCard",
        target: { card: "c-81d2" },
        state: expect.objectContaining({ target: "not-in-window" }),
      },
    ]);
  });

  it("says Show the card's card is in the window when the window holds it", async () => {
    useShellStore.setState({
      cards: [card({ id: "c-81d2", status: "ready", taskId: "FORK-104" })],
    });
    const { steps } = bridgeTrail(PRESS);
    await traceFrameAction(null, "tasks", "point.showCard", { cardId: "c-81d2" }, () => true);
    expect(steps[0]?.state).toEqual(expect.objectContaining({ target: "in-window" }));
  });
});

// Item 7: the tab the press was in. A fixed bug: a press on the Keyboard tab
// while Settings showed Keyboard named no Settings section, since the
// Settings screen clears the store's request once it opens the tab.
describe("the Settings section a press sees", () => {
  beforeEach(resetShell);
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** The page as `SettingsScreen.tsx` draws it: its open section's panel names the section. */
  function settingsPage(section: string) {
    vi.stubGlobal("document", {
      querySelector: (selector: string) =>
        selector === "[data-settings-section]"
          ? { getAttribute: (name: string) => (name === "data-settings-section" ? section : null) }
          : null,
    });
  }

  it("names the section on screen after the screen took the request", () => {
    useShellStore.setState({ view: "settings", settingsSection: null });
    settingsPage("keyboard");
    expect(windowState().settings).toBe("keyboard");
  });
});
