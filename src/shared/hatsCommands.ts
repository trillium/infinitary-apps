import * as m from "./i18n/messages.generated.ts";
import type { KeyboardCommand } from "./keyboardCommands";
import { searchWords } from "./searchWords";

/**
 * Settings → Keyboard's Cursorless group (docs/hats.md): VS Code's
 * `cursorless.toggleDecorations`, which hides the hats and leaves Cursorless on.
 */
export const HATS_TOGGLE = {
  get label() {
    return m.commandHatsToggle();
  },
  get searchWords() {
    return searchWords(m.commandHatsToggleWords());
  },
  scope: "window",
  runs: "shell",
  repeat: false,
  risk: "view",
  keys: [{ key: "h", ctrl: true, alt: true }],
} as const satisfies KeyboardCommand;

/**
 * The window's line height for hats (docs/hats.md, "Line height for hats").
 * No default key: it is a setting a person turns rarely, so it is chosen by
 * name in command search or by `window run` from a voice program, or given a
 * key in Settings → Keyboard.
 */
export const HATS_LINE_HEIGHT = {
  get label() {
    return m.commandHatsLineHeight();
  },
  get searchWords() {
    return searchWords(m.commandHatsLineHeightWords());
  },
  scope: "window",
  runs: "shell",
  repeat: false,
  risk: "view",
  keys: [],
} as const satisfies KeyboardCommand;

/** Hat mode: the next keys name a hat. Its writing actions edit the message box, so `window run` refuses it. */
export const HATS_TAKE = {
  get label() {
    return m.commandHatsTake();
  },
  get searchWords() {
    return searchWords(m.commandHatsTakeWords());
  },
  scope: "window",
  runs: "shell",
  repeat: false,
  risk: "edit",
  keys: [{ key: "h", ctrl: true, meta: true }],
} as const satisfies KeyboardCommand;

/**
 * Opens Cursorless's own cheatsheet page in the browser (docs/hats.md, "The
 * cheatsheet"), as Talon's "cursorless cheat sheet" does in Infinitary's
 * window. ⌃⌥/ on a Mac; a chord a Mac holds ⌃ for has no key on Linux and
 * Windows, where Ctrl takes ⌘'s place.
 */
export const HATS_CHEATSHEET = {
  get label() {
    return m.commandHatsCheatsheet();
  },
  get searchWords() {
    return searchWords(m.commandHatsCheatsheetWords());
  },
  scope: "window",
  runs: "shell",
  repeat: false,
  risk: "navigate",
  keys: [{ key: "/", ctrl: true, alt: true }],
} as const satisfies KeyboardCommand;
