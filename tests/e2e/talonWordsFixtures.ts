/**
 * The person's Talon spoken-forms file as cursorless-talon writes it, placed in
 * a launch's scratch HOME for journeys (docs/hats.md, "The cheatsheet").
 *
 * @journey-area src/main/cursorless/
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Writes `~/.cursorless/state.json` with `text` as its whole content, whether or not it is Talon's. */
export function talonWordsInHome(text: string): (home: string) => void {
  return (home) => {
    mkdirSync(join(home, ".cursorless"), { recursive: true });
    writeFileSync(join(home, ".cursorless", "state.json"), text);
  };
}
