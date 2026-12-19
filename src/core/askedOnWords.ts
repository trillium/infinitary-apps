import { AsyncLocalStorage } from "node:async_hooks";
import type { WordsPassed } from "@shared/wordsAuthority";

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

/** The device the words were typed on, beside what the evidence keeps: only the press itself needs its id. */
type Pressing = { words: PressWords; place: WordsPassed["place"] };

const pressing = new AsyncLocalStorage<Pressing>();

/** Runs a card press for the captain's words, so `CardActions.act` records it as theirs. */
export function onTheWords<T>(words: PressWords, place: WordsPassed["place"], work: () => T): T {
  return pressing.run({ words, place }, work);
}

/** The words the press running now is for, when it is one. */
export function wordsNow(): PressWords | undefined {
  return pressing.getStore()?.words;
}

/** The device whose words make the press running now, when words do: what the button opens, opens there. */
export function pressedOnWords(): Pick<Pressing, "place"> | undefined {
  return pressing.getStore();
}
