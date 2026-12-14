import * as m from "@shared/i18n/messages.generated";
import type { SearchRow } from "@shared/search";

/** The most rows one group of command search shows from the one search. */
export const EVERYTHING_GROUP_ROWS = 5;
/** Fewer typed characters than this ask the one search nothing. */
export const EVERYTHING_MIN_CHARS = 2;

export type EverythingGroup = "cards" | "earlier" | "tasks" | "knowledge";

/** Command search's row for one record the one search found (docs/search.md). */
export type EverythingSearchRow = {
  everythingId: string;
  group: EverythingGroup;
  kind: SearchRow["kind"];
  /** The row's id in the record: a card, a task or a knowledge entry. */
  recordId: string;
  /** The task key, when the card or task has one. */
  key: string | null;
  label: string;
  context: string;
  refusal: null;
};

export function groupHeading(group: EverythingGroup): string {
  switch (group) {
    case "cards":
      return m.shellCardSearchGroup();
    case "earlier":
      return m.shellSearchEarlierCards();
    case "tasks":
      return m.shellSearchTasks();
    case "knowledge":
      return m.shellSearchKnowledge();
  }
}

/**
 * The rows under Earlier cards, Tasks and Knowledge, and the open cards the
 * words found by their body that the title search missed. `shown` holds the
 * ids of open cards the window already lists, so none appears twice.
 */
export function everythingRows(
  found: readonly SearchRow[],
  shown: ReadonlySet<string>,
  /** The key as the window draws it (the Task keys setting). */
  shownKey: (key: string) => string,
  /** Whether an open card can be put forward from this window. */
  searchable: (cardId: string) => boolean,
): EverythingSearchRow[] {
  const count: Record<EverythingGroup, number> = { cards: 0, earlier: 0, tasks: 0, knowledge: 0 };
  const rows: EverythingSearchRow[] = [];
  for (const hit of found) {
    const group: EverythingGroup =
      hit.kind === "task"
        ? "tasks"
        : hit.kind === "knowledge"
          ? "knowledge"
          : hit.state === "open"
            ? "cards"
            : "earlier";
    if (group === "cards" && (shown.has(hit.id) || !searchable(hit.id))) continue;
    if (count[group] >= EVERYTHING_GROUP_ROWS) continue;
    count[group] += 1;
    rows.push({
      everythingId: `${hit.kind}:${hit.id}`,
      group,
      kind: hit.kind,
      recordId: hit.id,
      key: hit.key,
      label: hit.title,
      context: [hit.project, hit.key ? shownKey(hit.key) : null, hit.snippet]
        .filter(Boolean)
        .join(" · "),
      refusal: null,
    });
  }
  const order: EverythingGroup[] = ["cards", "earlier", "tasks", "knowledge"];
  return rows.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
}
