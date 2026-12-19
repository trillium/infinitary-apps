import { AsyncLocalStorage } from "node:async_hooks";

/**
 * What a card press on the captain's typed words carries to the card's
 * evidence (docs/card-evidence.md, "A press from the captain's words"): the
 * host builds it from the words it checked, never the first mate.
 */
export type PressWords = {
  /** Where the first mate cited the words: turn, a card's id, crewmate-tab or standing. */
  from: string;
  /** The ask the words belong to, when the record keeps one. */
  askId?: string;
  /** The screen or program they came from, as the record names it. */
  screen: string;
};

const pressing = new AsyncLocalStorage<PressWords>();

/** Runs a card press for the captain's words, so `CardActions.act` records it as theirs. */
export function onTheWords<T>(words: PressWords, work: () => T): T {
  return pressing.run(words, work);
}

/** The words the press running now is for, when it is one. */
export function wordsNow(): PressWords | undefined {
  return pressing.getStore();
}
