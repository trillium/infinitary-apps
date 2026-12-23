/**
 * The Cursorless cheatsheet's data as the panel and its card read it: the
 * types here, the values in `data.generated.ts`, which
 * `scripts/generate-cursorless-cheatsheet.ts` writes from Cursorless's own
 * `getCheatsheetInfo` (vendored under `src/renderer/src/cursorless`) and the
 * support table of the window (`src/renderer/src/hats/cursorlessSupport.ts`).
 */
export type CheatsheetVariation = { spokenForm: string; description: string };
export type CheatsheetItem = { id: string; type?: string; variations: CheatsheetVariation[] };
export type CheatsheetSection = { id: string; name: string; items: CheatsheetItem[] };

/** One hat mode key and what it does, by the name of its action; the words are the panel's own. */
export type HatModeKey = { keys: string; action: string };

export type CheatsheetData = {
  /** Cursorless's sections, kept to what the window answers, in Cursorless's order. */
  sections: CheatsheetSection[];
  /** Actions that need a text box that can be edited, listed after the ones that work on any word. */
  boxActions: CheatsheetItem[];
  /** The count of actions that work, anywhere and in a text box. */
  working: { any: number; box: number; refused: number };
  /** Hat colors and shapes by Cursorless's own id, with the spoken form each has. */
  colors: CheatsheetItem[];
  shapes: CheatsheetItem[];
  /** Hat mode's keys as `src/shared/hats.ts` defines them. */
  hatModeKeys: HatModeKey[];
};
