/**
 * The Cursorless cheatsheet as a panel reads it (`cursorless.cheatsheet`).
 * Type-only, as every panel contract is.
 */

/** One spoken form of the Cursorless cheatsheet and what it does. */
export type PanelCheatsheetVariation = { spokenForm: string; description: string };
export type PanelCheatsheetItem = {
  id: string;
  type?: string;
  variations: PanelCheatsheetVariation[];
};
export type PanelCheatsheetSection = { id: string; name: string; items: PanelCheatsheetItem[] };

/** One hat mode key and what it does, by the name of its action. */
export type PanelCheatsheetHatKey = { keys: string; action: string };

/** The Cursorless cheatsheet's data, in the words of the person's Talon file or Cursorless's own. */
export type PanelCheatsheetData = {
  /** Cursorless's sections, kept to what the window answers, in Cursorless's order. */
  sections: PanelCheatsheetSection[];
  /** Actions that need a text box that can be edited, listed after the ones that work on any word. */
  boxActions: PanelCheatsheetItem[];
  /** The count of actions that work, anywhere and in a text box. */
  working: { any: number; box: number; refused: number };
  /** Hat colors and shapes by Cursorless's own id, with the spoken form each has. */
  colors: PanelCheatsheetItem[];
  shapes: PanelCheatsheetItem[];
  hatModeKeys: PanelCheatsheetHatKey[];
  /**
   * Each action's spoken form by Cursorless's action id, the first one as the rows show it,
   * for a note that names an action the page does not list; an action with no words is absent.
   */
  actionWords: Record<string, string>;
};

/**
 * `cursorless.cheatsheet`: the person's own Talon words as the cheatsheet's data,
 * read on the computer whose window shows the panel; or why it has none, and the panel keeps
 * Cursorless's own words: `~/.cursorless/state.json` is `missing` there, or `unreadable`, which
 * a web browser always answers, as its page can read no file, so there it says nothing of the file.
 */
export type PanelCursorlessCheatsheet =
  | { words: "own"; data: PanelCheatsheetData }
  | { words: "default"; reason: "missing" | "unreadable" };
