import type { SearchRow } from "@shared/search";
import { describe, expect, it } from "vitest";
import { EVERYTHING_GROUP_ROWS, everythingRows } from "./everythingSearchRows";

/**
 * Intent: FORK-450's one search in command search. The title search already
 * lists the open cards it finds; these rows add what only the body words
 * found, under the headings Cards, Earlier cards, Tasks and Knowledge.
 */
const row = (over: Partial<SearchRow> & Pick<SearchRow, "kind" | "id" | "state">): SearchRow => ({
  key: "FORK-1",
  title: `Title of ${over.id}`,
  project: "Fork",
  when: 1,
  where: "body",
  snippet: "words around the hit",
  ...over,
});

describe("rows command search adds from the one search", () => {
  it("groups an earlier card, a task and an entry, and adds an open card its title missed", () => {
    const found = [
      row({ kind: "knowledge", id: "c-1", state: "active", key: null, project: null }),
      row({ kind: "task", id: "t-1", state: "done", key: "FORK-7" }),
      row({ kind: "card", id: "card-old", state: "closed" }),
      row({ kind: "card", id: "card-open", state: "open" }),
    ];
    const rows = everythingRows(
      found,
      new Set(),
      (key) => key,
      () => true,
    );
    expect(rows.map((one) => [one.group, one.recordId])).toEqual([
      ["cards", "card-open"],
      ["earlier", "card-old"],
      ["tasks", "t-1"],
      ["knowledge", "c-1"],
    ]);
    expect(rows[2]?.context).toBe("Fork · FORK-7 · words around the hit");
    expect(rows[3]?.context).toBe("words around the hit");
  });

  it("leaves out an open card the window already lists or cannot put forward", () => {
    const found = [
      row({ kind: "card", id: "listed", state: "open" }),
      row({ kind: "card", id: "held", state: "open" }),
    ];
    expect(
      everythingRows(
        found,
        new Set(["listed"]),
        (key) => key,
        (id) => id !== "held",
      ),
    ).toEqual([]);
  });

  it("shows the key as the window draws it and at most five rows a group", () => {
    const found = Array.from({ length: EVERYTHING_GROUP_ROWS + 3 }, (_, index) =>
      row({ kind: "task", id: `t-${index}`, state: "open", key: "FORK-9" }),
    );
    const rows = everythingRows(
      found,
      new Set(),
      () => "Fork-9",
      () => true,
    );
    expect(rows).toHaveLength(EVERYTHING_GROUP_ROWS);
    expect(rows[0]?.context).toContain("Fork-9");
  });
});
