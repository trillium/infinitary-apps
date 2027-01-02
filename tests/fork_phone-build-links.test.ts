import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { directUnitReach } from "../scripts/unit-reach";

/**
 * Intent: an edit that stops the phone splitting words by the computer's separators runs the test that would fail for
 * it, though the phone's scripts are built and no import leads from them to their tests (the review of "iPhone hats
 * follow the computer's word separators").
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const HATS = "tests/phone-hats-engine.test.ts";
const SETTINGS = "tests/phone-settings-pages.test.ts";

describe("the phone's built scripts and their tests", () => {
  it.each([
    ["src/renderer/src/hats/fork_wordSeparators.ts", HATS],
    ["src/shared/cursorlessEngine.ts", HATS],
    ["ios/Infinitary/HatsRuntime/hatsEngine.ts", HATS],
    ["scripts/generate-phone-hats.ts", HATS],
    ["src/renderer/src/settings/fork_phoneSeparators.ts", SETTINGS],
  ])("%s selects %s alone", (changed, reader) => {
    expect(directUnitReach([changed], [HATS, SETTINGS], root)).toEqual([reader]);
  });
});
