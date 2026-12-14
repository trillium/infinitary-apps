import type { SearchArgs, SearchRow } from "@shared/search";
import { useEffect, useState } from "react";
import { EVERYTHING_GROUP_ROWS, EVERYTHING_MIN_CHARS } from "./everythingSearchRows";

/** How long typing rests before the one search is asked, so each key does not ask. */
const EVERYTHING_REST_MS = 180;

/**
 * One read for each group, so newer cards never fill the page and leave Tasks
 * and Knowledge empty. Open cards ask for more because the title search
 * already lists some, and each of those is dropped from the group.
 */
const GROUP_READS: readonly Omit<SearchArgs, "words">[] = [
  { kinds: ["card"], state: "open", limit: EVERYTHING_GROUP_ROWS * 3 },
  { kinds: ["card"], state: "closed", limit: EVERYTHING_GROUP_ROWS },
  { kinds: ["task"], limit: EVERYTHING_GROUP_ROWS },
  { kinds: ["knowledge"], limit: EVERYTHING_GROUP_ROWS },
];

/**
 * What the one search finds for the typed words (docs/search.md), asked once
 * typing rests. An older home that lacks the search, or a failed read, finds
 * nothing and leaves the title search as it was.
 */
export function useEverythingSearch(query: string, active: boolean): readonly SearchRow[] {
  const words = query.trim();
  const [found, setFound] = useState<{ words: string; rows: readonly SearchRow[] }>({
    words: "",
    rows: [],
  });
  useEffect(() => {
    if (!active || words.length < EVERYTHING_MIN_CHARS) return;
    let stale = false;
    const timer = setTimeout(() => {
      Promise.all(
        GROUP_READS.map((group) =>
          window.infinitary.search
            .everything({ words, ...group })
            .then((answer) => answer.rows)
            .catch(() => [] as readonly SearchRow[]),
        ),
      ).then((groups) => {
        if (!stale) setFound({ words, rows: groups.flat() });
      });
    }, EVERYTHING_REST_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [words, active]);
  return active && found.words === words ? found.rows : [];
}
