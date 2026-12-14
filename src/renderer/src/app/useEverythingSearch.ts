import type { SearchRow } from "@shared/search";
import { useEffect, useState } from "react";
import { EVERYTHING_MIN_CHARS } from "./everythingSearchRows";

/** How long typing rests before the one search is asked, so each key does not ask. */
const EVERYTHING_REST_MS = 180;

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
      window.infinitary.search
        .everything({ words, limit: 30 })
        .then((answer) => {
          if (!stale) setFound({ words, rows: answer.rows });
        })
        .catch(() => {
          if (!stale) setFound({ words, rows: [] });
        });
    }, EVERYTHING_REST_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [words, active]);
  return active && found.words === words ? found.rows : [];
}
