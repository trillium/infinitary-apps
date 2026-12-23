import { describe, expect, it } from "vitest";
import {
  type AreaTab,
  type AreaTabState,
  areaTabStep,
  lendAreaTabs,
  type TabArea,
} from "./areaTabs";
import type { CenterView } from "./stack";
import { card, DECIDE } from "./storeTestKit";

// The captain's ask for Talon: Next tab and Previous tab move between the tabs of the area the
// keyboard is in, the conversation's Everything and Cards counting as two tabs, under the
// standing rule that the fork ships each feature behind a switch that is on by default.

const decision = (id: string) => card({ id, status: "ready", actions: DECIDE });
const HOME: AreaTabState = {
  view: "home",
  cards: [decision("a"), decision("b")],
  heldBackCardIds: [],
  records: [],
};
const CONVERSATION: AreaTabState = { ...HOME, conversation: { view: "everything" } };
const SETTINGS: AreaTabState = { ...HOME, view: "settings" };
const VIEW_TABS: AreaTab[] = [
  { id: "everything", label: "Everything" },
  { id: "cards", label: "Cards" },
];
const SETTINGS_TABS: AreaTab[] = [
  { id: "general", label: "General" },
  { id: "appearance", label: "Appearance" },
  { id: "projects", label: "Projects" },
  { id: "keyboard", label: "Keyboard" },
];
const NO_COLUMN = () => null;

/** Lends `tabs` showing `shown`, and answers each place the area was asked to show. */
function lend(area: TabArea, tabs: AreaTab[], shown: number) {
  const chosen: number[] = [];
  const unlend = lendAreaTabs(area, { tabs, shown, choose: (index) => chosen.push(index) });
  return { chosen, unlend };
}

function step(s: AreaTabState, dir: 1 | -1, column: () => CenterView | null = NO_COLUMN) {
  const move = areaTabStep(s, dir, column);
  move?.();
  return move !== null;
}

describe("Next tab and Previous tab in the area the keyboard is in", () => {
  it("goes from Everything to Cards in the conversation, and round again at either end", () => {
    const everything = lend("conversation", VIEW_TABS, 0);
    try {
      expect(step(CONVERSATION, 1)).toBe(true);
      expect(step(CONVERSATION, -1)).toBe(true);
      expect(everything.chosen).toEqual([1, 1]);
    } finally {
      everything.unlend();
    }
    const cards = lend("conversation", VIEW_TABS, 1);
    try {
      expect(step(CONVERSATION, 1)).toBe(true);
      expect(step(CONVERSATION, -1)).toBe(true);
      expect(cards.chosen).toEqual([0, 0]);
    } finally {
      cards.unlend();
    }
  });

  it("opens the next Settings tab down, and goes round from the last to the first", () => {
    const appearance = lend("settings", SETTINGS_TABS, 1);
    try {
      step(SETTINGS, 1);
      step(SETTINGS, -1);
      expect(appearance.chosen).toEqual([2, 0]);
    } finally {
      appearance.unlend();
    }
    const keyboard = lend("settings", SETTINGS_TABS, 3);
    try {
      step(SETTINGS, 1);
      expect(keyboard.chosen).toEqual([0]);
    } finally {
      keyboard.unlend();
    }
  });

  it("leaves a task card's strip and other views to the strip's own commands", () => {
    const view = lend("conversation", VIEW_TABS, 0);
    const settings = lend("settings", SETTINGS_TABS, 0);
    try {
      // The stack and the list have no area tabs: the task card's strip answers there.
      expect(step(HOME, 1)).toBe(false);
      expect(step({ ...HOME, cardView: "list" }, 1)).toBe(false);
      // A card a conversation tile opened stands over the conversation.
      expect(step({ ...HOME, conversation: { opened: "a" } }, 1)).toBe(false);
      expect(view.chosen).toEqual([]);
      expect(settings.chosen).toEqual([]);
    } finally {
      view.unlend();
      settings.unlend();
    }
  });

  it("steps the conversation's tabs side by side only while the keyboard is in its column", () => {
    const view = lend("conversation", VIEW_TABS, 0);
    const sideBySide: AreaTabState = { ...HOME, conversation: null, viewBand: 3 };
    try {
      expect(step(sideBySide, 1, () => "stack")).toBe(false);
      expect(step(sideBySide, 1, () => "list")).toBe(false);
      // Before the keyboard reaches a column, it is on the stack's.
      expect(step(sideBySide, 1)).toBe(false);
      expect(step(sideBySide, 1, () => "conversation")).toBe(true);
      expect(view.chosen).toEqual([1]);
    } finally {
      view.unlend();
    }
  });

  it("answers with the newest drawing's tabs while an outgoing one still lends its own", () => {
    const outgoing = lend("conversation", VIEW_TABS, 0);
    const incoming = lend("conversation", VIEW_TABS, 1);
    try {
      step(CONVERSATION, 1);
      expect(incoming.chosen).toEqual([0]);
      expect(outgoing.chosen).toEqual([]);
    } finally {
      incoming.unlend();
    }
    try {
      step(CONVERSATION, 1);
      expect(outgoing.chosen).toEqual([1]);
    } finally {
      outgoing.unlend();
    }
    expect(step(CONVERSATION, 1)).toBe(false);
  });

  it("leaves every area to the task card's strip with Next tab follows the view off", () => {
    const view = lend("conversation", VIEW_TABS, 0);
    const settings = lend("settings", SETTINGS_TABS, 0);
    try {
      expect(step({ ...CONVERSATION, nextTabFollowsView: false }, 1)).toBe(false);
      expect(step({ ...SETTINGS, nextTabFollowsView: false }, 1)).toBe(false);
      expect(step({ ...CONVERSATION, nextTabFollowsView: true }, 1)).toBe(true);
      expect(view.chosen).toEqual([1]);
      expect(settings.chosen).toEqual([]);
    } finally {
      view.unlend();
      settings.unlend();
    }
  });
});
