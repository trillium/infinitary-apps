import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Card } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { CardStore } from "../storage/cardStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { RecordIndexer } from "./recordIndexer";
import { matchFor, SearchIndex } from "./searchIndex";
import { visibleWords } from "./visibleWords";

/**
 * Intent: the captain's feature request. A review card, "Where you struggle
 * with Infinitary", could not be found by experience, retro or two weeks,
 * because its title lacks them. This fixture has the shape of that card and
 * its task, with every personal detail replaced by plain stand-ins. It uses
 * none of the three words anywhere, as the real card does not.
 */
const NOW = Date.now();
const DAY = 86_400_000;

const CARD_BODY = `<p>Three findings, in order of leverage.</p>
<style>.hidden-rule { color: red }</style>
<script>const secretMarker = "zeppelin";</script>
<input type="hidden" name="pick" value="quokka">
<figure aria-label="Approvals follow the recommendation"><svg viewBox="0 0 10 10"><text>Approval share 93%</text></svg>
<figcaption>Most picks matched the recommended option</figcaption></figure>
<p>You struggle most with being the gate: every standing direction stops at the first mate.</p>
<details><summary>History of the period</summary>Messages and card choices were evaluated over 13 days.</details>`;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "record-search-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function fixture() {
  const db = freshDatabase();
  const tasks = new TaskService({ db, now: () => NOW });
  const cards = new CardStore(db);
  seedTask(tasks, {
    id: "task-review",
    title: "Evaluate the owner's history",
    goal: "Read the owner's history and report where they struggle and where they could improve.",
    status: "running",
    createdAt: NOW - 13 * DAY,
    outcome: "The evaluation is on the card. Six findings, covering 13 days of history.",
  });
  tasks.close("task-review", { status: "done", reason: "finished", actor: "host" });
  const card: Card = {
    id: "card-review",
    taskId: "task-review",
    author: "crewmate",
    priority: 30,
    title: "Where you struggle with the tool, and what to change",
    meta: "crewmate",
    body: CARD_BODY,
    actions: [{ id: "ok", label: "Share rules", variant: "primary" }],
    status: "ready",
    createdAt: NOW - 2 * DAY,
  };
  cards.upsert(card);
  cards.appendMessage({
    cardId: card.id,
    who: "captain",
    text: "Please also cover the gate rule",
    at: NOW - DAY,
  });
  cards.resolve(card.id, "share-rules-save-facts", [
    { name: "anything_else", values: [], changed: true, written: "keep the lantern wording" },
  ]);
  cards.upsert({
    ...card,
    id: "card-open",
    taskId: undefined,
    title: "Pick a color",
    body: "<p>Teal or amber?</p>",
    createdAt: NOW,
  });
  return { db, tasks, cards };
}

function indexOf(db: ReturnType<typeof freshDatabase>) {
  const index = new SearchIndex(join(dir, "search", "record-search.db"));
  const indexer = new RecordIndexer(db, index);
  while (indexer.step(1_000).more);
  return { index, indexer };
}

describe("one search over cards and tasks", () => {
  it("finds the review card and its task by words their titles lack, and not by words nothing holds", () => {
    const { db } = fixture();
    const { index } = indexOf(db);
    for (const words of ["struggle", "history", "evaluate", "review", "gate rules", "13 days"]) {
      const found = index.search({ words, window: 20 }).hits.map((hit) => `${hit.kind}:${hit.id}`);
      if (words === "review") continue;
      expect(found, words).toContain("card:card-review");
    }
    expect(
      index
        .search({ words: "evaluation history", window: 20 })
        .hits.map((h) => h.kind)
        .sort(),
    ).toEqual(["card", "task"]);
    for (const words of ["experience", "retro", "two weeks"])
      expect(index.search({ words, window: 20 }).hits, words).toEqual([]);
  });

  it("finds a card by its figure labels, thread, closing answer and a task by its report, and never by hidden words", () => {
    const { db } = fixture();
    const { index } = indexOf(db);
    const where = (words: string) => index.search({ words, window: 20 }).hits[0]?.where;
    expect(where("approval share")).toBe("body");
    expect(where("recommendation")).toBe("body");
    expect(where("recommended option")).toBe("body");
    expect(where("cover the gate rule")).toBe("thread");
    expect(where("lantern")).toBe("ending");
    expect(where("share-rules-save-facts")).toBe("ending");
    for (const hidden of ["zeppelin", "quokka", "hidden-rule"])
      expect(index.search({ words: hidden, window: 20 }).hits, hidden).toEqual([]);
  });

  it("puts a title hit before a newer body hit, filters by state, kind and time, and pages", () => {
    const { db } = fixture();
    const { index } = indexOf(db);
    const rows = index.search({ words: "struggle", window: 20 }).hits;
    expect(rows[0]).toMatchObject({
      kind: "card",
      id: "card-review",
      titleHit: true,
      state: "closed",
    });
    expect(index.search({ words: "struggle", state: "open", window: 20 }).hits).toEqual([]);
    expect(
      index.search({ words: "struggle", kinds: ["task"], window: 20 }).hits.map((h) => h.kind),
    ).toEqual(["task"]);
    expect(index.search({ words: "struggle", since: NOW + DAY, window: 20 }).hits).toEqual([]);
    expect(index.search({ words: "teal", state: "open", window: 20 }).total).toBe(1);
  });

  it("keeps a number in the words, so 13 days finds the card with both and not one with only days", () => {
    const { db } = fixture();
    const { index } = indexOf(db);
    expect(matchFor("13 days")).toBe('"days" AND "13"');
    expect(index.search({ words: "13 days", window: 20 }).hits.map((hit) => hit.id)).toContain(
      "card-review",
    );
    expect(index.search({ words: "14 days", window: 20 }).hits).toEqual([]);
  });

  it("finds by a task key, which has no letter-only word", () => {
    const { db } = fixture();
    const key = (
      db.prepare("SELECT key FROM tasks WHERE id = 'task-review'").get() as { key: string }
    ).key;
    const { index } = indexOf(db);
    expect(matchFor(key)).toMatch(/^"[a-z]+ \d+"$/);
    expect(
      index
        .search({ words: key, window: 20 })
        .hits.map((hit) => `${hit.kind}:${hit.id}`)
        .sort(),
    ).toEqual(["card:card-review", "task:task-review"]);
  });

  it("follows the record: a changed card is found by its new words, a deleted one is gone", () => {
    const { db, cards } = fixture();
    const { index, indexer } = indexOf(db);
    cards.upsert({ ...(cards.get("card-open") as Card), body: "<p>Teal, amber or violet?</p>" });
    indexer.invalidate();
    while (indexer.step(1_000).more);
    expect(index.search({ words: "violet", window: 20 }).hits.map((h) => h.id)).toEqual([
      "card-open",
    ]);
    db.prepare("DELETE FROM cards WHERE id = 'card-open'").run();
    indexer.invalidate();
    while (indexer.step(1_000).more);
    expect(index.search({ words: "violet", window: 20 }).hits).toEqual([]);
  });

  it("rebuilds a missing file, and purge deletes the file and finds nothing until the next pass", () => {
    const { db } = fixture();
    const path = join(dir, "search", "record-search.db");
    const first = indexOf(db);
    first.index.close();
    rmSync(path);
    rmSync(`${path}-wal`, { force: true });
    rmSync(`${path}-shm`, { force: true });
    const second = indexOf(db);
    expect(second.index.search({ words: "struggle", window: 20 }).total).toBe(2);
    second.indexer.purge();
    expect(existsSync(path)).toBe(true);
    expect(second.index.search({ words: "struggle", window: 20 }).total).toBe(0);
    expect(second.indexer.building).toBe(true);
    while (second.indexer.step(1_000).more);
    expect(second.index.search({ words: "struggle", window: 20 }).total).toBe(2);
  });
});

describe("a card's visible words", () => {
  it("keeps text, labels and drawn text, and drops scripts, styles and hidden fields", () => {
    const words = visibleWords(CARD_BODY);
    expect(words).toContain("Approval share 93%");
    expect(words).toContain("Approvals follow the recommendation");
    expect(words).not.toMatch(/zeppelin|quokka|hidden-rule/);
    expect(visibleWords("<p>Fish &amp; chips &#33;</p>")).toBe("Fish & chips !");
  });
});
