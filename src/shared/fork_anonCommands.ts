import * as m from "./i18n/messages.generated.ts";
import type { KeyboardCommand } from "./keyboardCommands";
import { searchWords } from "./searchWords";

/**
 * Anon mode on or off (docs/fork_anon-mode.md). No default key: it is chosen by
 * name in command search or by `window run` from a voice program, or given
 * a key in Settings → Keyboard.
 */
export const ANON_TOGGLE = {
  get label() {
    return m.commandAnonToggle();
  },
  get searchWords() {
    return searchWords(m.commandAnonToggleWords());
  },
  scope: "window",
  runs: "shell",
  repeat: false,
  risk: "view",
  keys: [],
} as const satisfies KeyboardCommand;
