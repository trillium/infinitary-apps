import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { commandFor, type KeyPress } from "../src/shared/keyboard";

// The captain asked to go back to a card by saying "card back" (2026-12-23). Talon presses a key
// and never names the command, so the key its file presses must be the one the window answers.

const CODES: Record<string, string> = { "[": "BracketLeft", "]": "BracketRight" };

/** The press Talon makes for `key(cmd-alt-shift-[)`, as a Mac reports it to the window. */
function pressOf(chord: string): KeyPress {
  const [key = "", ...held] = chord.split("-").reverse();
  return {
    key,
    code: CODES[key] ?? "",
    meta: held.includes("cmd"),
    ctrl: held.includes("ctrl"),
    alt: held.includes("alt"),
    shift: held.includes("shift"),
    composing: false,
    repeat: false,
  };
}

describe("the Talon words card back", () => {
  it("press the key that goes back to the last card used", () => {
    const file = readFileSync(
      new URL("../talon/infinitary_card_back.talon", import.meta.url),
      "utf8",
    );
    const chord = /^card back: key\((.+)\)$/m.exec(file)?.[1];
    if (!chord) throw new Error('No "card back" words press a key');
    expect(commandFor(pressOf(chord), {})).toBe("cards.back");
  });
});
