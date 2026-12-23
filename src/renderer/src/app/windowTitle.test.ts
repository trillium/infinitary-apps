import { describe, expect, it } from "vitest";
import type { AreaTab, AreaTabs, TabArea } from "./areaTabs";
import { card, DECIDE } from "./storeTestKit";
import { type TitleState, windowTitleOf } from "./windowTitle";

// The captain's ask for Talon, which picks its commands by the window's title: the title says
// which view is showing, such as the conversation's Everything or Cards, in the format the
// captain was shown before the build, under the standing rule that the fork ships each feature
// behind a switch that is on by default.

const decision = (id: string) => card({ id, status: "ready", actions: DECIDE });
const HOME: TitleState = {
  view: "home",
  cards: [decision("a"), decision("b")],
  cardIndex: 0,
  heldBackCardIds: [],
  records: [],
};
const VIEW_TABS: AreaTab[] = [
  { id: "everything", label: "Everything" },
  { id: "cards", label: "Cards" },
];
const SETTINGS_TABS: AreaTab[] = [
  { id: "general", label: "General" },
  { id: "keyboard", label: "Keyboard" },
];
const NO_COLUMN = () => null;
const NONE_LENT = (): AreaTabs | undefined => undefined;

function lending(lends: Partial<Record<TabArea, AreaTabs>>) {
  return (area: TabArea) => lends[area];
}
const shown = (tabs: AreaTab[], at: number): AreaTabs => ({ tabs, shown: at, choose: () => {} });

describe("the window title", () => {
  it("names the conversation and which of Everything and Cards it draws", () => {
    const conversation = { ...HOME, conversation: {} };
    const drawing = (at: number) => lending({ conversation: shown(VIEW_TABS, at) });
    expect(windowTitleOf(conversation, NO_COLUMN, drawing(0))).toBe(
      "Infinitary - Conversation - Everything",
    );
    expect(windowTitleOf(conversation, NO_COLUMN, drawing(1))).toBe(
      "Infinitary - Conversation - Cards",
    );
    // Before the conversation draws, the title reads the view the window keeps for it.
    expect(windowTitleOf({ ...HOME, conversation: { view: "cards" } }, NO_COLUMN, NONE_LENT)).toBe(
      "Infinitary - Conversation - Cards",
    );
    expect(windowTitleOf(conversation, NO_COLUMN, NONE_LENT)).toBe(
      "Infinitary - Conversation - Everything",
    );
  });

  it("names the stack, a task tab shown on it, and the list", () => {
    expect(windowTitleOf(HOME, NO_COLUMN, NONE_LENT)).toBe("Infinitary - Stack");
    expect(windowTitleOf({ ...HOME, cardView: "list" }, NO_COLUMN, NONE_LENT)).toBe(
      "Infinitary - List",
    );
    const record = (open: TitleState["records"][number]) => ({ ...HOME, records: [open] });
    expect(windowTitleOf(record({ taskId: "t1", view: "timeline" }), NO_COLUMN, NONE_LENT)).toBe(
      "Infinitary - Stack - Timeline",
    );
    expect(windowTitleOf(record({ taskId: "t1" }), NO_COLUMN, NONE_LENT)).toBe(
      "Infinitary - Stack - Info",
    );
    expect(windowTitleOf(record({ crewmateTaskId: "t1" }), NO_COLUMN, NONE_LENT)).toBe(
      "Infinitary - Stack - Crewmate",
    );
    // A Browser tab is named by its fixed word, never by the page it browses.
    expect(windowTitleOf(record({ browserTaskId: "t1" }), NO_COLUMN, NONE_LENT)).toBe(
      "Infinitary - Stack - Browser",
    );
    // A closed card read again is the stack's own card, not one of a task's tabs.
    expect(windowTitleOf(record({ pastCardId: "a" }), NO_COLUMN, NONE_LENT)).toBe(
      "Infinitary - Stack",
    );
  });

  it("names Settings and its shown tab", () => {
    const settings = { ...HOME, view: "settings" as const };
    expect(windowTitleOf(settings, NO_COLUMN, lending({ settings: shown(SETTINGS_TABS, 1) }))).toBe(
      "Infinitary - Settings - Keyboard",
    );
    // At a phone's width Settings lists its sections with no tab shown.
    expect(windowTitleOf(settings, NO_COLUMN, NONE_LENT)).toBe("Infinitary - Settings");
  });

  it("names the column the keyboard is in while views stand side by side", () => {
    const columns: TitleState = { ...HOME, conversation: null, viewBand: 3 };
    const lent = lending({ conversation: shown(VIEW_TABS, 1) });
    expect(windowTitleOf(columns, () => "conversation", lent)).toBe(
      "Infinitary - Conversation - Cards",
    );
    expect(windowTitleOf(columns, () => "list", lent)).toBe("Infinitary - List");
    expect(windowTitleOf(columns, () => "stack", lent)).toBe("Infinitary - Stack");
    expect(windowTitleOf(columns, NO_COLUMN, lent)).toBe("Infinitary - Stack");
  });

  it("stays the app's name alone with Window title names the view off", () => {
    const lent = lending({
      conversation: shown(VIEW_TABS, 1),
      settings: shown(SETTINGS_TABS, 1),
    });
    const off = { windowTitleNamesView: false };
    expect(windowTitleOf({ ...HOME, ...off, conversation: {} }, NO_COLUMN, lent)).toBe(
      "Infinitary",
    );
    expect(windowTitleOf({ ...HOME, ...off, view: "settings" }, NO_COLUMN, lent)).toBe(
      "Infinitary",
    );
    expect(windowTitleOf({ ...HOME, windowTitleNamesView: true }, NO_COLUMN, lent)).toBe(
      "Infinitary - Stack",
    );
  });
});
