import { describe, expect, it } from "vitest";
import type { KeyboardModules } from "../scripts/docs-site-keyboard.ts";
import { BUNDLE_PATTERN, spokenName, talonCommands, talonFile } from "../scripts/talon-keyboard.ts";
import * as keyboard from "../src/shared/keyboard";
import * as keymap from "../src/shared/keymap";
import * as presets from "../src/shared/keyPresets";
import * as panelCards from "../src/shared/plugins/panelCards";
import * as windowRun from "../src/shared/windowRun";

/**
 * Talon voice commands from the Vim preset (the captain's ask on FORK-198's
 * card): spoken names from the app's own command list, "when not typing"
 * handled, scoped so the fork build's bundle id matches too.
 */

const modules = { keyboard, keymap, presets, panelCards } as unknown as KeyboardModules;
// The Node project's typecheck does not list the renderer, so the command search rows load by a computed path.
const rowsPath = "../src/renderer/src/app/commandRows";
const rows: unknown = await import(/* @vite-ignore */ rowsPath);
const extra = { windowRun, rows } as unknown as Parameters<typeof talonFile>[1];

describe("the Talon scope", () => {
  const matches = (bundle: string) => new RegExp(BUNDLE_PATTERN.slice(1, -1)).test(bundle);

  it("matches the release build's bundle id and the fork build's, and no other app", () => {
    expect(matches("com.getinfinitary.infinitary")).toBe(true);
    expect(matches("com.getinfinitary.infinitary.dev")).toBe(true);
    expect(matches("com.getinfinitary.infinitaryx")).toBe(false);
    expect(matches("com.getinfinitary.infinitary.dev.helper")).toBe(false);
    expect(matches("xcom.getinfinitary.infinitary")).toBe(false);
  });
});

describe("spoken names", () => {
  it("reads a label as plain lowercase words", () => {
    expect(spokenName("Go to the card's reply")).toBe("go to the cards reply");
    expect(spokenName("Press the note's Done or Got it")).toBe("press the notes done or got it");
  });
});

describe("the Vim preset as Talon commands", () => {
  const { commands, skipped } = talonCommands(modules, extra);
  const byId = new Map(commands.map((c) => [c.id, c]));

  it("presses a key that works while typing when the command has one", () => {
    // Vim gives Go to the main message ⌘L beside I when not typing.
    expect(byId.get("focus.main-message")).toMatchObject({ how: "keys", keys: "cmd-l" });
  });

  it("never sends a key that works only when not typing: such a command is said to command search", () => {
    // Vim gives Move left only H when not typing.
    expect(byId.get("move.left")).toMatchObject({ how: "search", label: "Move left" });
    expect(talonFile(modules, extra)).not.toMatch(/^ {4}key\(h\)$/m);
  });

  it("never answers a card by voice, and says what it left out", () => {
    expect(byId.has("cards.choice-1")).toBe(false);
    expect(skipped.map((s) => s.id)).toContain("cards.choice-1");
    expect(byId.has("updates.now")).toBe(false);
  });

  it("scopes the file to the app on a Mac", () => {
    expect(talonFile(modules, extra)).toContain(`app.bundle: ${BUNDLE_PATTERN}\nos: mac\n-\n`);
  });
});
