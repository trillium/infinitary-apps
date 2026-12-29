import type { SpokenFormsAnswer } from "@shared/cursorlessWords";
import type { PanelCursorlessCheatsheet as CheatsheetRead } from "@shared/personal/contracts";
import { buildCheatsheetData } from "./cheatsheetBuild";

/**
 * The `cursorless.cheatsheet` read's value (docs/hats.md, "The cheatsheet"):
 * the window's computer's answer about the person's Talon file, as the page
 * reads it. A file that was read becomes the page's data in the person's own
 * words; any other answer is the page's defaults, with why.
 */
export function presentCheatsheet(answer: SpokenFormsAnswer): CheatsheetRead {
  if (answer.status !== "read") return { words: "default", reason: answer.status };
  try {
    return { words: "own", data: buildCheatsheetData(answer.entries) };
  } catch {
    // Words the page cannot be built from are a file it cannot use, said under the title as an unreadable one.
    return { words: "default", reason: "unreadable" };
  }
}
