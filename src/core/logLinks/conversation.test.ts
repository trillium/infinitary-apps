import { LOG_CONVERSATION_LIMIT_MAX } from "@shared/logLinks";
import { describe, expect, it } from "vitest";
import { readConversation } from "./conversation";

// FORK-732: the page reads the newest entries and pages back with a cursor that stays true as new ones arrive.
const turns = (count: number) => ({
  status: "idle",
  turns: [
    ...Array.from({ length: count }, (_, i) => ({
      id: `t${i}`,
      at: 1000 + i,
      kind: i % 2 === 0 ? "user" : "assistant",
      text: `entry ${i}`,
    })),
    { id: "u", at: 9999, kind: "usage", text: "tokens" },
  ],
});
const observe = (count: number) => ({ detail: async () => turns(count) as never });

describe("readConversation", () => {
  it("answers the newest entries with a cursor, leaving usage rows out", async () => {
    const answer = await readConversation(observe(300), { limit: 100 });
    expect(answer.total).toBe(300);
    expect(answer.entries).toHaveLength(100);
    expect(answer.entries[0]).toMatchObject({ n: 200, text: "entry 200" });
    expect(answer.entries.at(-1)).toMatchObject({ n: 299, text: "entry 299" });
    expect(answer.cursor).toBe("200");
  });

  it("pages back from a cursor, and ends with no cursor at the first entry", async () => {
    const older = await readConversation(observe(300), { before: "200", limit: 150 });
    expect(older.entries.map((e) => e.n)).toEqual(Array.from({ length: 150 }, (_, i) => 50 + i));
    expect(older.cursor).toBe("50");
    const first = await readConversation(observe(300), { before: "50", limit: 150 });
    expect(first.entries[0]?.n).toBe(0);
    expect(first.cursor).toBeNull();
  });

  it("holds a cursor true while newer entries arrive, and caps the limit at 500", async () => {
    const later = await readConversation(observe(320), { before: "200", limit: 10 });
    expect(later.entries.map((e) => e.n)).toEqual(Array.from({ length: 10 }, (_, i) => 190 + i));
    const all = await readConversation(observe(900), { limit: 5000 });
    expect(all.entries).toHaveLength(LOG_CONVERSATION_LIMIT_MAX);
  });

  it("treats a cursor that is not a number as the newest page", async () => {
    const answer = await readConversation(observe(10), { before: "abc" });
    expect(answer.entries).toHaveLength(10);
  });
});
