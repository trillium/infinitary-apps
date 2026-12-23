import * as m from "./i18n/messages.generated.ts";
import type { KeyboardCommand } from "./keyboardCommands";
import type { PaneId } from "./paneShapes";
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

/** Each pane's name as the window says it: the words of its swap command. */
export const PANE_WORDS: Record<PaneId, () => string> = {
  activity: m.hatsPaneActivity,
  automation: m.hatsPaneAutomation,
  "inference-use": m.hatsPaneInferenceUse,
};

/**
 * Saying a pane's shape alone (docs/hats.md, "Pane shapes"): the plain hats go
 * to that pane and the card area wears its shape; again, they go back. Chosen by
 * name in command search or by the Talon door request, so it has no key.
 */
function swapCommand(pane: PaneId) {
  return {
    get label() {
      return m.commandHatsSwapPane({ pane: PANE_WORDS[pane]() });
    },
    get searchWords() {
      return searchWords(`${m.commandHatsSwapPaneWords()}, ${PANE_WORDS[pane]()}`);
    },
    scope: "window",
    runs: "shell",
    repeat: false,
    risk: "view",
    keys: [],
  } as const satisfies KeyboardCommand;
}

export const HATS_SWAP_ACTIVITY = swapCommand("activity");
export const HATS_SWAP_AUTOMATION = swapCommand("automation");
export const HATS_SWAP_INFERENCE_USE = swapCommand("inference-use");
