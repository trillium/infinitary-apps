import { describe, expect, it } from "vitest";
import { KnowledgeStore } from "./knowledgeStore";

/**
 * Intent: the one search's knowledge rows (docs/search.md) page by one order,
 * name hit then newer, and a date range cuts the entries before the window does.
 */
function store() {
  const knowledge = KnowledgeStore.inMemory();
  const add = (id: string, at: number, words: { title: string; body: string }) => {
    knowledge.insertEntry({
      id,
      scope: "captain",
      kind: "concept",
      revision: 1,
      lifecycle: "active",
      author: "captain",
      createdAt: at,
      updatedAt: at,
      lane: "personal",
    });
    knowledge.index(
      { id, scope: "captain", kind: "concept", lifecycle: "active" },
      { title: words.title, aliases: "", body: words.body },
    );
  };
  // c-mid is the best match by relevance and c-new the newest, so the newer order puts c-new ahead; c-old is a title hit and comes first either way.
  add("c-old", 1_000, { title: "Ledger", body: "ledger ledger ledger ledger" });
  add("c-mid", 2_000, { title: "Notes", body: "one ledger line" });
  add("c-new", 3_000, { title: "Other", body: "a ledger mention among many other words here" });
  return knowledge;
}

describe("the knowledge rows of the one search", () => {
  it("lists a name hit first and then the newer, whatever the window", () => {
    const knowledge = store();
    const ids = (limit: number) =>
      knowledge.find(["captain"], '"ledger"', limit).hits.map((hit) => hit.id);
    expect(ids(3)).toEqual(["c-old", "c-new", "c-mid"]);
    expect(ids(2)).toEqual(ids(3).slice(0, 2));
  });

  it("applies since and until before the window, so a recent entry outside the best matches is found", () => {
    const knowledge = store();
    expect(knowledge.find(["captain"], '"ledger"', 1, { since: 2_500 }).hits.map((h) => h.id)).toEqual([
      "c-new",
    ]);
    expect(knowledge.find(["captain"], '"ledger"', 5, { until: 2_500 }).hits.map((h) => h.id)).toEqual([
      "c-old",
      "c-mid",
    ]);
  });

  it("counts every match beyond the window", () => {
    const found = store().find(["captain"], '"ledger"', 1);
    expect(found.hits).toHaveLength(1);
    expect(found.total).toBe(3);
  });

  it("leaves a retired entry out", () => {
    const knowledge = store();
    // Only the entry's lifecycle changes: its words stay indexed, so find's own clause must leave it out.
    knowledge.advance("c-new", 2, "retired", 4_000);
    const found = knowledge.find(["captain"], '"ledger"', 5);
    expect(found.hits.map((h) => h.id)).not.toContain("c-new");
    expect(found.total).toBe(2);
  });
});
