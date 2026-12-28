import type { PanelReads } from "@infinitary/contracts";
import { useEffect, useState } from "react";
import type { CheatsheetData } from "./data";
import { CHEATSHEET_DATA } from "./data.generated";

/**
 * Which words the page shows (docs/hats.md, "The cheatsheet"): Cursorless's
 * own until the window's computer answers, then the person's own Talon words
 * when their file was read, and Cursorless's with the reason when it was not.
 */
export type WordsView = {
  data: CheatsheetData;
  /** `loading` until the first answer; `own` for the person's file; `default` with why not. */
  source: "loading" | "own" | "missing" | "unreadable";
};

const LOADING: WordsView = { data: CHEATSHEET_DATA, source: "loading" };

/** Follows the `cursorless.cheatsheet` read, which the window answers from its own computer. */
export function useWords(reads: PanelReads): WordsView {
  const [view, setView] = useState<WordsView>(LOADING);
  useEffect(
    () =>
      reads.subscribe("cursorless.cheatsheet", (read) =>
        setView(
          read.words === "own"
            ? { data: read.data, source: "own" }
            : { data: CHEATSHEET_DATA, source: read.reason },
        ),
      ),
    [reads],
  );
  return view;
}
