import type {
  PanelCheatsheetData,
  PanelCheatsheetHatKey,
  PanelCheatsheetItem,
  PanelCheatsheetSection,
  PanelCheatsheetVariation,
  PanelCursorlessCheatsheet,
} from "@infinitary/contracts";

/**
 * The Cursorless cheatsheet's data as the panel and its card read it: the
 * types here, the values in `data.generated.ts`, which
 * `scripts/generate-cursorless-cheatsheet.ts` writes from Cursorless's own
 * `getCheatsheetInfo` (vendored under `src/renderer/src/cursorless`) and the
 * support table of the window (`src/renderer/src/hats/cursorlessSupport.ts`).
 */
export type CheatsheetVariation = PanelCheatsheetVariation;
export type CheatsheetItem = PanelCheatsheetItem;
export type CheatsheetSection = PanelCheatsheetSection;

/** One hat mode key and what it does, by the name of its action; the words are the panel's own. */
export type HatModeKey = PanelCheatsheetHatKey;

export type CheatsheetData = PanelCheatsheetData;

/**
 * What the `cursorless.cheatsheet` read delivers (docs/hats.md, "The
 * cheatsheet"): the page's data built from the person's own Talon words, or
 * why it is not - the file is missing or unreadable on the window's computer -
 * in which case the panel keeps the Cursorless defaults of `data.generated.ts`.
 */
export type CheatsheetRead = PanelCursorlessCheatsheet;
