import type { SpokenFormsAnswer } from "@shared/cursorlessWords";
import type { CheatsheetRead } from "../../../panels/cursorless/data";
import { buildCheatsheetData } from "./cheatsheetBuild";

/**
 * The `cursorless.cheatsheet` read's value (docs/hats.md, "The cheatsheet"):
 * the window's computer's answer about the person's Talon file, as the page
 * reads it. A file that was read becomes the page's data in the person's own
 * words; any other answer is the page's defaults, with why.
 */
export function presentCheatsheet(answer: SpokenFormsAnswer): CheatsheetRead {
  return answer.status === "read"
    ? { words: "own", data: buildCheatsheetData(answer.entries) }
    : { words: "default", reason: answer.status };
}
