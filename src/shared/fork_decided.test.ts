import { describe, expect, it } from "vitest";
import {
  DECIDED_LIST_LIMIT,
  DECIDED_NOTE_KEY,
  decidedListAnswer,
  decidedListOf,
} from "./fork_decided";

const entry = (question: string, choice: string) => ({
  question,
  choice,
  why: "It is routine.",
  change: "Reply in the Crewmate tab.",
});
const progress = (at: number, decided: unknown) => ({
  at,
  kind: "progress",
  data: { [DECIDED_NOTE_KEY]: decided },
});

// INA-482's approved plan, part decided-list: the task keeps a list of its
// decided entries, newest first, and a reply that changes a call shows the new one.
describe("decidedListOf", () => {
  it("lists decided entries newest first, whatever order the events come in", () => {
    const list = decidedListOf([
      progress(100, entry("Which test layer?", "Unit tests")),
      progress(300, entry("What to name the file?", "fork_decidedList.ts")),
      progress(200, entry("Which library?", "The existing one")),
    ]);
    expect(list.map((item) => item.question)).toEqual([
      "What to name the file?",
      "Which library?",
      "Which test layer?",
    ]);
    expect(list[0]).toMatchObject({ choice: "fork_decidedList.ts", at: 300 });
  });

  it("shows a changed call once, as its newest entry, matching the question by its words", () => {
    const list = decidedListOf([
      progress(100, entry("Which test layer?", "Unit tests")),
      progress(500, entry("  which TEST layer? ", "A journey")),
    ]);
    expect(list).toHaveLength(1);
    expect(list[0]?.choice).toBe("A journey");
  });

  it("skips lines that carry no decided entry, another kind of event, and a malformed entry", () => {
    const list = decidedListOf([
      { at: 1, kind: "progress", data: null },
      { at: 2, kind: "progress", data: { plan: [] } },
      { at: 3, kind: "report", data: { [DECIDED_NOTE_KEY]: entry("Q", "A") } },
      progress(4, { question: "Only a question" }),
      progress(5, entry("Kept?", "Yes")),
    ]);
    expect(list.map((item) => item.question)).toEqual(["Kept?"]);
  });

  it("holds at most the limit, newest first", () => {
    const events = Array.from({ length: DECIDED_LIST_LIMIT + 5 }, (_, n) =>
      progress(n + 1, entry(`Question ${n}`, "A")),
    );
    const list = decidedListOf(events);
    expect(list).toHaveLength(DECIDED_LIST_LIMIT);
    expect(list[0]?.question).toBe(`Question ${DECIDED_LIST_LIMIT + 4}`);
  });
});

describe("decidedListAnswer", () => {
  it("hands the crewmate its list so far and says where to fold it", () => {
    const answer = decidedListAnswer(decidedListOf([progress(1, entry("Which layer?", "Unit"))]));
    expect(answer).toContain("free section titled Decided for you");
    expect(answer).toContain("- Which layer? -> Unit");
  });

  it("hands back every entry the task shows, never a shorter list", () => {
    const events = Array.from({ length: 45 }, (_, n) =>
      progress(n + 1, entry(`Question ${n}`, "A")),
    );
    const answer = decidedListAnswer(decidedListOf(events));
    expect(answer.split("\n").filter((line) => line.startsWith("- "))).toHaveLength(45);
  });

  it("says nothing while the list is empty", () => {
    expect(decidedListAnswer([])).toBe("");
  });
});
