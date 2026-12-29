import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { commandFor, type KeyPress } from "../src/shared/keyboard";

// The captain asked to go back to a card by saying "card back" (2026-12-23). Talon presses a key
// and never names the command, so the key its file presses must be one the window answers.

/**
 * The presses a Mac on the U.S. layout reports for chords holding ⌥ and ⌘, read from macOS itself
 * (`NSEvent.characters` of each key event): the key is the character ⌥ types, never the key's own.
 */
const REPORTED: Record<string, Pick<KeyPress, "key" | "code" | "shift">> = {
  "cmd-alt-b": { key: "∫", code: "KeyB", shift: false },
  "cmd-alt-shift-[": { key: "”", code: "BracketLeft", shift: true },
};

describe("the Talon words card back", () => {
  it("press a key that goes back to the last card used, as a Mac reports it", () => {
    const file = readFileSync(
      new URL("../talon/infinitary_card_back.talon", import.meta.url),
      "utf8",
    );
    const chord = /^card back: key\((.+)\)$/m.exec(file)?.[1] ?? "";
    const reported = REPORTED[chord];
    if (!reported) throw new Error(`No reading of what a Mac reports for "${chord}"`);
    expect(
      commandFor(
        { ...reported, meta: true, alt: true, ctrl: false, composing: false, repeat: false },
        {},
      ),
    ).toBe("cards.back");
  });
});
