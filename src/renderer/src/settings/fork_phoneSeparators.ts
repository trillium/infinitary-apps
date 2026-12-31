import {
  type CursorlessEngineSettings,
  cursorlessEngineFrom,
  separatorsFrom,
  separatorsText,
} from "@shared/cursorlessEngine";
import * as m from "@shared/i18n/messages.generated";
import { keyboardPage, phonePage } from "./phonePages";

/** The Word separators row of the phone's Settings → Keyboard (docs/hats.md, "On the iPhone"). */
export type PhoneSeparators = {
  title: string;
  description: string;
  /** The separators as the field shows them, each with a space between. */
  text: string;
  /** The saved row, which a change hands back; absent while there is none to change. */
  row?: CursorlessEngineSettings;
  /** Why the field is off: the computer keeps no such row. */
  update?: string;
};

/**
 * The row from the computer's answer: undefined until it is read, null from a
 * computer that does not list `cursorless-engine-settings`. Both show VS
 * Code's default, which the phone's hats split by meanwhile.
 */
function phoneSeparators(engine: unknown, home: string): PhoneSeparators {
  const row = cursorlessEngineFrom(engine);
  const shown = {
    title: m.settingsKeyboardCursorlessSeparators(),
    description: m.settingsKeyboardCursorlessSeparatorsDescription(),
    text: separatorsText(row.wordSeparators),
  };
  if (engine === null)
    return { ...shown, update: m.viewCursorlessEngineUpdateThere({ mac: home }) };
  return engine === undefined ? shown : { ...shown, row };
}

/** `keyboardPage` with the Word separators row last; a page that only says to update there gets no row. */
function keyboardWithSeparators(input: { hats: unknown; engine?: unknown; home: string }) {
  const page = keyboardPage(input);
  return "row" in page ? { ...page, separators: phoneSeparators(input.engine, input.home) } : page;
}

/** The row to save once a person typed over the field, read as the window's field reads it. */
function typedSeparators(input: {
  typed: string;
  row: CursorlessEngineSettings;
}): CursorlessEngineSettings {
  return { ...input.row, wordSeparators: separatorsFrom(input.typed) };
}

/** `phonePage` for the phone's script: Keyboard has its Word separators row, and `typedSeparators` answers what that row saves. */
export function forkPhonePage(name: string, input: string): string {
  if (name === "keyboard") return JSON.stringify(keyboardWithSeparators(JSON.parse(input)));
  if (name === "typedSeparators") return JSON.stringify(typedSeparators(JSON.parse(input)));
  return phonePage(name, input);
}
