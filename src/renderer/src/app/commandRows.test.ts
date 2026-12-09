import { inLanguage, setCurrentLanguage } from "@shared/i18n/current";
import * as m from "@shared/i18n/messages.generated";
import {
  APP_PANEL_COMMANDS_BEFORE,
  type Bindings,
  COMMAND_IDS,
  type CommandSections,
  DEFAULT_BINDINGS,
  KEYBOARD_COMMANDS,
  keyHint,
  type PanelCommand,
  type PanelCommandId,
  panelCommandId,
  type WindowCommandId,
} from "@shared/keyboard";
import { DEFAULT_SAVED_KEYMAP, resolveBindings } from "@shared/keymap";
import type { KeySystem } from "@shared/platform";
import { describe, expect, it } from "vitest";
import { englishSectionLabel } from "../plugins/builtin/manifest";
import {
  type CommandRow,
  commandMatches,
  commandOffered,
  SEARCHED_COMMANDS,
  type SearchListRow,
  searchRows,
  selectedSearchIndex,
  stepSelection,
} from "./commandRows";

/** The window's command list, through searchRows, with no section row. */
function commandList(
  query: string,
  refusal: (id: WindowCommandId | PanelCommandId) => string | null,
  bindings: Bindings,
  sections: CommandSections = {},
  panels: readonly PanelCommand[] = [],
  system: KeySystem = "mac",
  labels: Partial<Record<WindowCommandId, string>> = {},
): CommandRow[] {
  return searchRows(query, refusal, bindings, sections, panels, system, labels).flatMap((row) =>
    "id" in row ? [row] : [],
  );
}

describe("command search's list", () => {
  it("lists every window command but search itself, in the catalog's order", () => {
    expect(SEARCHED_COMMANDS).toEqual(
      COMMAND_IDS.filter(
        (id) => KEYBOARD_COMMANDS[id].scope === "window" && id !== "commands.search",
      ),
    );
  });

  // INF-6955's approved plan: the crew's page commands say projects while
  // the crew animation is grouped by project.
  it("shows and finds a command by the label the window gives it", () => {
    const labels = { "computers.next": m.crewNextProjects() };
    const rows = commandList("next projects", () => null, DEFAULT_BINDINGS, {}, [], "mac", labels);
    expect(rows.map((row) => [row.id, row.label])).toEqual([["computers.next", "Next projects"]]);
  });

  it("finds the thread's command by the words a person might use for it", () => {
    expect(commandList("collapse", () => null, DEFAULT_BINDINGS).map((row) => row.id)).toEqual([
      "cards.thread",
    ]);
    // INF-6337: the conversation is the place for a person who thinks in a chat thread.
    expect(commandList("chat", () => null, DEFAULT_BINDINGS).map((row) => row.id)).toEqual([
      "cards.thread",
      "firstmate.reply",
    ]);
    // "thread" also names the thread's jump down (INF-3124), after the thread itself.
    expect(commandList("thread", () => null, DEFAULT_BINDINGS).map((row) => row.id)).toEqual([
      "cards.thread",
      "cards.thread-new",
    ]);
  });

  // INF-1690's accepted answer: no Secrets tab, and so no Open Secrets, until storage is enabled.
  it("lists Open Secrets only where this build keeps protected storage", () => {
    const ids = (secrets: boolean) =>
      commandList("open secrets", () => null, DEFAULT_BINDINGS, { secrets }).map((row) => row.id);
    expect(ids(true)).toEqual(["settings.secrets"]);
    expect(ids(false)).toEqual([]);
  });

  it("lists a command that acts in Devices only where this build offers Devices", () => {
    const ids = (devices: boolean) =>
      commandList("reach your macs", () => null, DEFAULT_BINDINGS, { devices }).map(
        (row) => row.id,
      );
    expect(ids(true)).toEqual(["devices.try-again"]);
    expect(ids(false)).toEqual([]);
    // A person who still says Mac finds it too.
    expect(
      commandList("reach your computers", () => null, DEFAULT_BINDINGS, { devices: true }).map(
        (row) => row.id,
      ),
    ).toEqual(["devices.try-again"]);
    expect(commandList("", () => null, DEFAULT_BINDINGS).map((row) => row.id)).not.toContain(
      "devices.try-again",
    );
  });

  // INF-7877 part 3: the new alias cannot move an existing command out of first place.
  it("keeps Next new card first for jump while finding Go to a card", () => {
    const ids = commandList("jump", () => null, DEFAULT_BINDINGS).map((row) => row.id);
    expect(ids[0]).toBe("cards.next-new");
    expect(ids).toContain("cards.go-to");
  });

  it("keeps a command whose words hold every typed word, in any order and case", () => {
    expect(commandMatches("Show the next card", "CARD next")).toBe(true);
    expect(commandMatches("Show the next card", "  ")).toBe(true);
    expect(commandMatches("Show the next card", "previous")).toBe(false);
  });

  it("finds a command by the other words it names, as well as its label's", () => {
    const words = ["release", "notes"];
    expect(commandMatches("Show what's new", "release notes", words)).toBe(true);
    expect(commandMatches("Show what's new", "new notes", words)).toBe(true);
    expect(commandMatches("Show what's new", "release card", words)).toBe(false);
    expect(commandList("release notes", () => null, DEFAULT_BINDINGS)).toEqual([
      { id: "whats-new.show", label: "Show what's new", keys: undefined, refusal: null },
    ]);
    for (const typed of ["new", "changes", "version"])
      expect(commandList(typed, () => null, DEFAULT_BINDINGS).map((row) => row.id)).toContain(
        "whats-new.show",
      );
  });

  // INF-3674's approved plan: command search also matches a command's English words.
  it("finds a command by its English words in another language, and lists it in that language", () => {
    setCurrentLanguage("en-XA");
    try {
      const rows = commandList("release notes", () => null, DEFAULT_BINDINGS);
      expect(rows.map((row) => row.id)).toEqual(["whats-new.show"]);
      expect(rows[0]?.label).toBe(m.commandWhatsNewShow());
      expect(rows[0]?.label).not.toBe("Show what's new");
      expect(
        commandList("show what's new", () => null, DEFAULT_BINDINGS).map((row) => row.id),
      ).toEqual(["whats-new.show"]);
    } finally {
      setCurrentLanguage("en");
    }
  });

  it("gives each row its key and its reason, read as the rows are drawn", () => {
    const rows = commandList(
      "card",
      (id) => (id === "cards.previous" ? "This is the only card" : null),
      DEFAULT_BINDINGS,
    );
    expect(rows).toEqual([
      { id: "focus.card-reply", label: "Go to the card's reply", keys: "⇧⌘L", refusal: null },
      { id: "focus.card-body", label: "Go to the card's body", keys: undefined, refusal: null },
      {
        id: "focus.card-actions",
        label: "Go to the card's buttons",
        keys: undefined,
        refusal: null,
      },
      {
        id: "cards.previous",
        label: "Show the previous card",
        keys: "⇧⌘[",
        refusal: "This is the only card",
      },
      { id: "cards.next", label: "Show the next card", keys: "⇧⌘]", refusal: null },
      { id: "cards.next-new", label: "Show the next new card", keys: "⌥⇧⌘]", refusal: null },
      // INF-8704's approved plan: one command switches the card stack to its list and back.
      {
        id: "cards.view",
        label: "Switch between the card stack and the card list",
        keys: "⇧⌘U",
        refusal: null,
      },
      { id: "cards.minimize", label: "Put card aside", keys: "⇧⌘M", refusal: null },
      // INF-4002: put every card aside, or bring them back, with ⌥ beside ⇧⌘M.
      {
        id: "cards.minimize-all",
        label: "Put every card aside or bring them back",
        keys: "⌥⇧⌘M",
        refusal: null,
      },
      {
        id: "cards.decline",
        label: "End the card with none of its choices",
        keys: undefined,
        refusal: null,
      },
      { id: "cards.maximize", label: "Maximize or restore card", keys: undefined, refusal: null },
      { id: "cards.find", label: "Find in this card", keys: "⌘F", refusal: null },
      // INF-8998's plan: Vim's / is a command of its own, with no key in Legacy.
      {
        id: "cards.find-or-task",
        label: "Find in this card or a task",
        keys: undefined,
        refusal: null,
      },
      // INF-9440's plan: moving a cursor in the card, with no key in Legacy.
      {
        id: "cards.cursor",
        label: "Move a cursor in the card",
        keys: undefined,
        refusal: null,
      },
      // INF-9001's plan: picking words by keys, with no key in Legacy.
      {
        id: "cards.select-words",
        label: "Select words in the card",
        keys: undefined,
        refusal: null,
      },
      // The approved desktop annotation plan makes Point at a searchable keyboard command.
      {
        id: "cards.point-at",
        label: KEYBOARD_COMMANDS["cards.point-at"].label,
        keys: keyHint("cards.point-at", DEFAULT_BINDINGS),
        refusal: null,
      },
      {
        id: "cards.thread",
        label: "Show or hide the card's thread",
        keys: "⌘\\",
        refusal: null,
      },
      // INF-4543: the card's sound strip has its command, so a clip plays from the keyboard.
      {
        id: "cards.sound",
        label: "Play or pause the card's sound",
        keys: undefined,
        refusal: null,
      },
      // INF-2261: a task card's Cards tab is a command too ("tab_order: Info, Cards, ...").
      { id: "cards.show-cards", label: "Show Cards", keys: undefined, refusal: null },
      // INF-4578's direction A: a card docked beside its browser page goes back to the card.
      { id: "browser.card", label: "Back to the card", keys: undefined, refusal: null },
      { id: "cards.go-to", label: "Go to a card", keys: undefined, refusal: null },
      { id: "cards.choice-1", label: "Press the recommended choice", keys: "⌘1", refusal: null },
      { id: "cards.choice-2", label: "Press the second choice", keys: "⌘2", refusal: null },
      { id: "cards.choice-3", label: "Press the third choice", keys: "⌘3", refusal: null },
      { id: "cards.choice-4", label: "Press the fourth choice", keys: "⌘4", refusal: null },
      {
        id: "cards.done",
        label: "Press the note's Done or Got it",
        keys: undefined,
        refusal: null,
      },
      // A label match ranks above a command found only by its other words.
      { id: "firstmate.reply", label: "Open the conversation", keys: undefined, refusal: null },
    ]);
  });

  it("shows the keys the window has installed, a changed one and a removed one", () => {
    const bindings = resolveBindings({
      ...DEFAULT_SAVED_KEYMAP,
      keys: { "cards.next": [{ key: "j", meta: true }], "focus.card-reply": [] },
    });
    expect(commandList("card", () => null, bindings).map((row) => [row.id, row.keys])).toEqual([
      ["focus.card-reply", undefined],
      ["focus.card-body", undefined],
      ["focus.card-actions", undefined],
      ["cards.previous", "⇧⌘["],
      ["cards.next", "⌘J"],
      ["cards.next-new", "⌥⇧⌘]"],
      ["cards.view", "⇧⌘U"],
      ["cards.minimize", "⇧⌘M"],
      ["cards.minimize-all", "⌥⇧⌘M"],
      ["cards.decline", undefined],
      ["cards.maximize", undefined],
      ["cards.find", "⌘F"],
      ["cards.find-or-task", undefined],
      ["cards.cursor", undefined],
      ["cards.select-words", undefined],
      ["cards.point-at", keyHint("cards.point-at", bindings)],
      ["cards.thread", "⌘\\"],
      ["cards.sound", undefined],
      ["cards.show-cards", undefined],
      ["browser.card", undefined],
      ["cards.go-to", undefined],
      ["cards.choice-1", "⌘1"],
      ["cards.choice-2", "⌘2"],
      ["cards.choice-3", "⌘3"],
      ["cards.choice-4", "⌘4"],
      ["cards.done", undefined],
      ["firstmate.reply", undefined],
    ]);
    expect(commandList("keyboard", () => null, bindings).map((row) => row.label)).toEqual([
      "Open Keyboard settings",
    ]);
  });

  it("moves the chosen row with the arrows, wrapping at either end", () => {
    expect(stepSelection(3, 0, 1)).toBe(1);
    expect(stepSelection(3, 2, 1)).toBe(0);
    expect(stepSelection(3, 0, -1)).toBe(2);
    expect(stepSelection(0, 0, 1)).toBe(-1);
    expect(stepSelection(3, -1, -1)).toBe(2);
  });
});

describe("a panel's commands in command search (docs/keyboard.md, \"A panel's commands\")", () => {
  const open = {
    id: panelCommandId("reading", "open"),
    label: "Open reading",
    panel: "Reading list",
    keys: [{ key: "e", meta: true }],
  } as const;
  const find = {
    id: panelCommandId("reading", "find"),
    label: "Find a piece",
    panel: "Reading list",
    keys: [],
  };

  it("follows the catalog's, under its panel's title, found by its words or its panel's", () => {
    const bindings = resolveBindings({ ...DEFAULT_SAVED_KEYMAP, keys: {} }, [open, find]);
    const refused = (id: string) => (id === find.id ? "Reading list has nothing to show" : null);
    const rows = commandList("", refused, bindings, { devices: false }, [open, find]);
    expect(rows.slice(-2)).toEqual([
      { id: open.id, label: "Open reading", panel: "Reading list", keys: "⌘E", refusal: null },
      {
        id: find.id,
        label: "Find a piece",
        panel: "Reading list",
        keys: undefined,
        refusal: "Reading list has nothing to show",
      },
    ]);
    expect(
      commandList("reading list", refused, bindings, { devices: false }, [open, find]).map(
        (row) => row.id,
      ),
    ).toEqual([open.id, find.id]);
    expect(
      commandList("piece", refused, bindings, { devices: false }, [open, find]).map(
        (row) => row.id,
      ),
    ).toEqual([find.id]);
  });

  it("finds a panel's command by the other words its manifest names", () => {
    const board = {
      id: panelCommandId("now", "board"),
      label: "Open task board",
      panel: "Tasks",
      keys: [],
      words: ["kanban", "columns"],
    };
    const bindings = resolveBindings({ ...DEFAULT_SAVED_KEYMAP, keys: {} }, [board]);
    const ids = (query: string) =>
      commandList(query, () => null, bindings, { devices: false }, [board]).map((row) => row.id);
    expect(ids("kanban")).toEqual([board.id]);
    expect(ids("tasks board")).toEqual([board.id]);
    expect(ids("spreadsheet")).toEqual([]);
  });

  it("lists the app's own panels' commands as the window's own: among the catalog's, under no title", () => {
    const board = {
      id: panelCommandId("now", "board"),
      label: "Open task board",
      panel: "Tasks",
      keys: [{ key: "b", meta: true }],
      own: true as const,
    };
    const bindings = resolveBindings({ ...DEFAULT_SAVED_KEYMAP, keys: {} }, [open, board]);
    const rows = commandList("", () => null, bindings, { devices: false }, [open, board]);
    const ids: string[] = rows.map((row) => row.id);
    // After the stage's commands, before Settings; other panels' still follow the catalog's.
    expect(ids.indexOf(board.id)).toBe(ids.indexOf(APP_PANEL_COMMANDS_BEFORE) - 1);
    expect(ids.at(-1)).toBe(open.id);
    expect(rows.find((row) => row.id === board.id)).toEqual({
      id: board.id,
      label: "Open task board",
      keys: "⌘B",
      refusal: null,
    });
    // "board" finds it before Open Keyboard settings, and its panel's title does not.
    const found = (query: string) =>
      commandList(query, () => null, bindings, { devices: false }, [open, board]).map(
        (row) => row.id,
      );
    expect(found("board").slice(0, 2)).toEqual([board.id, "settings.keyboard"]);
    expect(found("tasks")).not.toContain(board.id);
  });

  // INF-5299, the captain's "Translate the names in both the app and docs".
  it("lists the app's own panels' commands in the window's language, found by their English too", () => {
    const board = {
      id: panelCommandId("now", "board"),
      label: "Open task board",
      panel: "Tasks",
      keys: [{ key: "b", meta: true }],
      words: ["kanban", "columns"],
      own: true as const,
    };
    const { own: _, ...copy } = board;
    const bindings = resolveBindings({ ...DEFAULT_SAVED_KEYMAP, keys: {} }, [board]);
    const english = inLanguage("en", () => ({
      label: m.commandPanelNowBoard(),
      word: m.commandPanelNowBoardWords().split(",")[0] ?? "",
    }));
    setCurrentLanguage("ar");
    try {
      const rows = (query: string, panels: (typeof board | typeof copy)[]) =>
        commandList(query, () => null, bindings, { devices: false }, panels);
      const own = rows("", [board]).find((row) => row.id === board.id);
      expect(own?.label).toBe(m.commandPanelNowBoard());
      expect(own?.label).not.toBe(english.label);
      for (const query of [m.commandPanelNowBoard(), english.label, english.word])
        expect(rows(query, [board]).map((row) => row.id)).toContain(board.id);
      // A copy of the folder added from elsewhere reads as its manifest names it.
      expect(rows("", [copy]).find((row) => row.id === copy.id)?.label).toBe(board.label);
    } finally {
      setCurrentLanguage("en");
    }
  });
});

// INF-7877 part 3: Enter acts on the selected row across live result updates.
it("looks up the same selected row ID or no row after list changes", () => {
  let seed = 7877;
  const draw = (size: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * size);
  };
  for (let i = 0; i < 10_000; i++) {
    const ids = [
      "command:cards.next-new",
      "card:offline-results",
      "card:pricing-review",
      "card:release-checklist",
    ];
    const selected = ids.splice(draw(ids.length), 1)[0];
    if (selected === undefined) throw new Error("Draw must select one of the fixture rows");
    const rows = ids.filter(() => draw(2) === 0);
    if (draw(2) === 0) rows.push("card:installer-smoke");
    const expected = draw(2) === 0 ? -1 : draw(rows.length + 1);
    if (expected !== -1) rows.splice(expected, 0, selected);
    expect(selectedSearchIndex(rows, selected)).toBe(expected);
  }
});

// The feature request: get to Intelligence by typing its name, including a one-letter miss.
describe("Settings sections in command search", () => {
  const offered = [
    { id: "general", label: "General", englishLabel: "General" },
    { id: "projects", label: "Projects", englishLabel: "Projects" },
    { id: "subscriptions", label: "Intelligence", englishLabel: "Intelligence" },
    { id: "usage", label: "Usage", englishLabel: "Usage" },
    { id: "devices", label: "Devices", englishLabel: "Devices" },
  ];
  const list = (
    query: string,
    settings: typeof offered = offered,
    gates: { devices?: boolean; secrets?: boolean } = { devices: true },
  ) => searchRows(query, () => null, DEFAULT_BINDINGS, gates, [], "mac", {}, settings);
  const idOf = (row: SearchListRow) => ("sectionId" in row ? row.sectionId : row.id);

  it("lists an offered section by its name, and not when that section is absent", () => {
    expect(list("intelligence").map(idOf)).toContain("subscriptions");
    expect(list("intelligence").find((row) => "sectionId" in row)).toEqual({
      sectionId: "subscriptions",
      label: "Settings: Intelligence",
      refusal: null,
    });
    expect(
      list(
        "intelligence",
        offered.filter((section) => section.id !== "subscriptions"),
      ).map(idOf),
    ).not.toContain("subscriptions");
  });

  it("lists a one-letter miss and letters in order below an exact word match", () => {
    const typo = searchRows(
      "intellgence",
      () => null,
      DEFAULT_BINDINGS,
      { devices: true },
      [],
      "mac",
      { "whats-new.show": "intellgence" },
      offered,
    );
    const sectionAt = typo.findIndex(
      (row) => "sectionId" in row && row.sectionId === "subscriptions",
    );
    const exact = typo.findIndex((row) => row.label.toLowerCase().includes("intellgence"));
    expect(exact).toBeGreaterThanOrEqual(0);
    expect(sectionAt).toBeGreaterThan(exact);
    expect(list("s t s i g e").map(idOf)[0]).toBe("subscriptions");
    const crowded = searchRows(
      "s t s i g e",
      () => null,
      DEFAULT_BINDINGS,
      { devices: true },
      [],
      "mac",
      { "whats-new.show": "Set a spending budget" },
      offered,
    );
    expect("sectionId" in crowded[0] && crowded[0].sectionId).toBe("subscriptions");
    const fragment = searchRows(
      "intl",
      () => null,
      DEFAULT_BINDINGS,
      { devices: true },
      [],
      "mac",
      { "whats-new.show": "intl" },
      offered,
    );
    const fragmentAt = fragment.findIndex(
      (row) => "sectionId" in row && row.sectionId === "subscriptions",
    );
    const word = fragment.findIndex((row) => row.label.toLowerCase() === "intl");
    expect(word).toBeGreaterThanOrEqual(0);
    expect(fragmentAt).toBeGreaterThan(word);
  });

  it("lists the Intelligence section ahead of Check for new models for subscriptions", () => {
    const ids = list("subscriptions").map(idOf);
    expect(ids.indexOf("subscriptions")).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf("subscriptions")).toBeLessThan(ids.indexOf("models.check"));
  });

  it("leaves an empty query as today's command list, with no section row", () => {
    const gates = { devices: true };
    expect(list("", offered, gates).some((row) => "sectionId" in row)).toBe(false);
    expect(list("", offered, gates).map(idOf)).toEqual(
      SEARCHED_COMMANDS.filter((id) => commandOffered(id, gates)),
    );
  });

  it("lists Open Usage and not a second Usage row", () => {
    const usage = list("usage");
    expect(usage.filter((row) => "id" in row && row.id === "settings.usage")).toHaveLength(1);
    expect(usage.some((row) => "sectionId" in row && row.sectionId === "usage")).toBe(false);
  });

  it("lists Devices above Try again to reach your computers", () => {
    const ids = list("devices").map(idOf);
    expect(ids.indexOf("devices")).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf("devices")).toBeLessThan(ids.indexOf("devices.try-again"));
  });

  it("lists Projects above the migrate command", () => {
    const ids = list("projects").map(idOf);
    expect(ids.indexOf("projects")).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf("projects")).toBeLessThan(ids.indexOf("projects.move-from-firstmate"));
  });

  it("keeps chat and thread in their current command order", () => {
    expect(list("chat").flatMap((row) => ("id" in row ? [row.id] : []))).toEqual([
      "cards.thread",
      "firstmate.reply",
    ]);
    expect(list("thread").flatMap((row) => ("id" in row ? [row.id] : []))).toEqual([
      "cards.thread",
      "cards.thread-new",
    ]);
  });

  it("finds a section by its English name when the tab is worded in another language", () => {
    expect(
      list("intelligence", [
        { id: "subscriptions", label: "الذكاء", englishLabel: "Intelligence" },
      ]).map(idOf),
    ).toContain("subscriptions");
  });

  it("reads that English name from the catalog, not from the tab's current words", () => {
    setCurrentLanguage("ar");
    try {
      expect(englishSectionLabel("subscriptions")).toBe("Intelligence");
      expect(englishSectionLabel("not-a-section")).toBeUndefined();
    } finally {
      setCurrentLanguage("en");
    }
  });
});

// INF-9684 part decline-words: command search finds Decline under dismiss, close, settled and no longer needed.
it("finds cards.decline under dismiss, close, settled and no longer needed", () => {
  for (const query of ["dismiss", "close", "settled", "no longer needed"]) {
    const matched = commandList(query, () => null, DEFAULT_BINDINGS).map((row) => row.id);
    expect(matched, `query "${query}" should match cards.decline`).toContain("cards.decline");
  }
});
