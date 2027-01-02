import type { CursorlessEngineSettings } from "@shared/cursorlessEngine";
import type { FakeIDE } from "../cursorless/lib-common/index";

/**
 * Gives an IDE Settings' word separators as its own configuration, which
 * Cursorless's tokenizer reads: the window's engine (`configureEngine` in
 * `hatAllocator.ts`) and the phone's (`ios/Infinitary/HatsRuntime/hatsEngine.ts`)
 * both split identifiers through it. Separators already set are left alone:
 * each change tells the engine's configuration listeners.
 */
export function setWordSeparators(
  ide: FakeIDE,
  { wordSeparators }: CursorlessEngineSettings,
): void {
  const set = ide.configuration.getOwnConfiguration("wordSeparators");
  if (
    set.length !== wordSeparators.length ||
    set.some((separator, index) => separator !== wordSeparators[index])
  ) {
    ide.configuration.mockConfiguration("wordSeparators", [...wordSeparators]);
  }
}
