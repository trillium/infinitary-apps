import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cardPageNoteId, gatherCardsInputSchema } from "@shared/cardPages";
import type { Card } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CARD_PAGES_FILE, CardPageStore } from "./cardPageStore";
import { type CardLook, CardPages } from "./cardPages";
import { gatherAnswerText } from "./homeCardPages";

// The captain's ask (FORK-495): the key is in no tool answer or card body,
// unknown ids are refused, and a second call revises the note in place.

type Raised = Omit<Card, "author" | "priority" | "status" | "createdAt" | "replies">;

let dir: string;
let cards: Map<string, CardLook>;
let raised: Raised[];
let withdrawn: string[];
let now: number;

function make(serving = true): { pages: CardPages; store: CardPageStore } {
  const store = new CardPageStore(dir);
  const pages = new CardPages({
    store,
    look: (id) => cards.get(id),
    raise: (card) => raised.push(card),
    withdraw: (id) => withdrawn.push(id),
    now: () => now,
  });
  if (serving) pages.serveWith({ address: (id, key) => `http://127.0.0.1:1/${id}/${key}` });
  return { pages, store };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "card-pages-"));
  cards = new Map([
    ["card-a", { title: "Merge the login fix", closed: false }],
    ["card-b", { title: "Pick a provider", closed: false }],
    ["card-done", { title: "Old question", closed: true }],
  ]);
  raised = [];
  withdrawn = [];
  now = 1_000;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("gather", () => {
  it("answers the page id and the kept and refused ids, and the key is nowhere in it, the note or the body", () => {
    const { pages, store } = make();
    const answer = pages.gather("task-1", {
      cardIds: ["card-a", "card-nope"],
      title: "Review",
    });
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    const key = JSON.parse(readFileSync(join(dir, CARD_PAGES_FILE), "utf8")).pages[0].key as string;
    expect(Buffer.from(key, "base64url")).toHaveLength(24);
    const seen = JSON.stringify([
      answer,
      gatherAnswerText(answer),
      raised,
      store.list(),
      store.get(answer.pageId),
    ]);
    expect(seen).not.toContain(key);
    expect(answer.kept).toEqual(["card-a"]);
    expect(answer.refused).toEqual([{ id: "card-nope", reason: "unknown card" }]);
    expect(gatherAnswerText(answer)).toContain("card-nope");
  });

  // FORK-496: at most 8 pages are up at once, and the answer says how one ends.
  it("refuses a ninth page while eight are up, and still revises one of them", () => {
    const { pages, store } = make();
    for (let at = 0; at < 8; at++) {
      cards.set(`card-${at}`, { title: `Card ${at}`, closed: false });
      expect(pages.gather("task-1", { cardIds: [`card-${at}`], title: "Review" }).ok).toBe(true);
    }
    const ninth = pages.gather("task-1", { cardIds: ["card-a"], title: "Review" });
    expect(ninth).toMatchObject({ ok: false });
    expect(ninth.ok ? "" : ninth.text).toContain("8 card pages are already up");
    expect(pages.gather("task-1", { cardIds: ["card-0"], title: "Again" })).toMatchObject({
      ok: true,
      revised: true,
    });
    pages.end(store.live()[0]?.id as string);
    expect(pages.gather("task-1", { cardIds: ["card-a"], title: "Review" }).ok).toBe(true);
  });

  it("refuses unknown ids by name and makes no page when none is known", () => {
    const { pages, store } = make();
    const answer = pages.gather("task-1", { cardIds: ["card-x", "card-y"], title: "Review" });
    expect(answer).toMatchObject({ ok: false });
    expect(answer.ok ? "" : answer.text).toContain("card-x");
    expect(answer.ok ? "" : answer.text).toContain("card-y");
    expect(store.list()).toEqual([]);
    expect(raised).toEqual([]);
  });

  it("makes no page when every card named is closed", () => {
    const { pages, store } = make();
    const answer = pages.gather("task-1", { cardIds: ["card-done"], title: "Review" });
    expect(answer).toMatchObject({ ok: false });
    expect(answer.ok ? "" : answer.text).toContain("already closed");
    expect(store.list()).toEqual([]);
    expect(raised).toEqual([]);
  });

  it("keeps a closed card on the page, marked closed", () => {
    const { pages } = make();
    pages.gather("task-1", { cardIds: ["card-a", "card-done"], title: "Review" });
    expect(raised[0]?.body).toContain("Old question");
    expect(raised[0]?.body).toContain("inf-muted");
  });

  it("revises one note in place when the same task names the same ids", () => {
    const { pages, store } = make();
    const first = pages.gather("task-1", { cardIds: ["card-a", "card-b"], title: "First" });
    const second = pages.gather("task-1", {
      cardIds: ["card-b", "card-a"],
      title: "Second",
      why: "Both need you",
    });
    expect(first.ok && second.ok && first.pageId === second.pageId).toBe(true);
    expect(second.ok && second.revised).toBe(true);
    expect(store.live()).toHaveLength(1);
    expect(raised.map((card) => card.id)).toEqual([
      cardPageNoteId((first as { pageId: string }).pageId),
      cardPageNoteId((first as { pageId: string }).pageId),
    ]);
    expect(raised[1]?.title).toContain("Second");
    expect(raised[1]?.body).toContain("Both need you");
  });

  it("makes another page for another task or other ids", () => {
    const { pages, store } = make();
    pages.gather("task-1", { cardIds: ["card-a"], title: "One" });
    pages.gather("task-2", { cardIds: ["card-a"], title: "Two" });
    pages.gather("task-1", { cardIds: ["card-a", "card-b"], title: "Three" });
    expect(store.live()).toHaveLength(3);
  });

  it("keeps the store's file private", () => {
    const { pages } = make();
    pages.gather(undefined, { cardIds: ["card-a"], title: "Review" });
    expect(statSync(join(dir, CARD_PAGES_FILE)).mode & 0o777).toBe(0o600);
  });
});

describe("the tool's input", () => {
  it("takes 1 to 12 ids and a title of at most 64 characters", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);
    expect(
      gatherCardsInputSchema.safeParse({ cardIds: ids(12), title: "x".repeat(64) }).success,
    ).toBe(true);
    expect(gatherCardsInputSchema.safeParse({ cardIds: ids(13), title: "x" }).success).toBe(false);
    expect(gatherCardsInputSchema.safeParse({ cardIds: [], title: "x" }).success).toBe(false);
    expect(
      gatherCardsInputSchema.safeParse({ cardIds: ids(1), title: "x".repeat(65) }).success,
    ).toBe(false);
  });

  it("refuses an empty id or an empty title", () => {
    expect(gatherCardsInputSchema.safeParse({ cardIds: ["card-a", ""], title: "x" }).success).toBe(
      false,
    );
    expect(gatherCardsInputSchema.safeParse({ cardIds: ["card-a"], title: "" }).success).toBe(
      false,
    );
  });
});

describe("the page's note", () => {
  it("is refused until a listener serves, and makes no note", () => {
    const { pages, store } = make(false);
    const answer = pages.gather("task-1", { cardIds: ["card-a"], title: "Review" });
    expect(answer).toMatchObject({ ok: false });
    expect(store.list()).toEqual([]);
    expect(raised).toEqual([]);
  });

  it("offers both buttons while serving, and the press answers with the address", () => {
    const { pages } = make();
    const made = pages.gather("task-1", { cardIds: ["card-a"], title: "Review" });
    if (!made.ok) throw new Error(made.text);
    expect(raised[0]?.actions?.map((action) => action.id)).toEqual([
      "open-card-page",
      "end-card-page",
    ]);
    expect(pages.open(made.pageId)).toMatch(
      new RegExp(`^http://127.0.0.1:1/${made.pageId}/[A-Za-z0-9_-]{32}$`),
    );
  });

  it("is drawn again without Open the page when the listener stops, and a press then answers nothing", () => {
    const { pages } = make();
    const made = pages.gather("task-1", { cardIds: ["card-a"], title: "Review" });
    if (!made.ok) throw new Error(made.text);
    pages.serveWith(undefined);
    expect(raised.at(-1)?.actions?.map((action) => action.id)).toEqual(["end-card-page"]);
    expect(pages.open(made.pageId)).toBeUndefined();
    pages.serveWith({ address: () => "x" });
    expect(raised.at(-1)?.actions?.map((action) => action.id)).toEqual([
      "open-card-page",
      "end-card-page",
    ]);
  });

  it("is drawn with Open the page when a listener starts after the notes were raised at boot", () => {
    const first = make();
    first.pages.gather("task-1", { cardIds: ["card-a"], title: "Review" });
    raised = [];
    const again = make(false);
    again.pages.sweep();
    expect(raised[0]?.actions?.map((action) => action.id)).toEqual(["end-card-page"]);
    again.pages.serveWith({ address: () => "x" });
    expect(raised[1]?.actions?.map((action) => action.id)).toEqual([
      "open-card-page",
      "end-card-page",
    ]);
  });
});

describe("when a page ends", () => {
  it("ends when every card is closed, and a dead page's address stays dead", () => {
    const { pages, store } = make();
    pages.serveWith({ address: (id, key) => `x/${id}/${key}` });
    const made = pages.gather("task-1", { cardIds: ["card-a", "card-b"], title: "Review" });
    if (!made.ok) throw new Error(made.text);
    cards.set("card-a", { title: "Merge the login fix", closed: true });
    pages.sweep();
    expect(store.live()).toHaveLength(1);
    expect(raised.at(-1)?.body).toContain("inf-muted");
    cards.set("card-b", { title: "Pick a provider", closed: true });
    pages.sweep();
    expect(store.live()).toEqual([]);
    expect(withdrawn).toEqual([cardPageNoteId(made.pageId)]);
    expect(pages.open(made.pageId)).toBeUndefined();
    expect(readFileSync(join(dir, CARD_PAGES_FILE), "utf8")).not.toContain('"key"');
  });

  it("ends after 7 days", () => {
    const { pages, store } = make();
    pages.gather("task-1", { cardIds: ["card-a"], title: "Review" });
    now += 7 * 24 * 60 * 60 * 1000 - 1;
    pages.sweep();
    expect(store.live()).toHaveLength(1);
    now += 1;
    pages.sweep();
    expect(store.live()).toEqual([]);
  });

  it("ends at End the page", () => {
    const { pages, store } = make();
    const made = pages.gather("task-1", { cardIds: ["card-a"], title: "Review" });
    if (!made.ok) throw new Error(made.text);
    pages.end(made.pageId);
    expect(store.live()).toEqual([]);
    expect(withdrawn).toHaveLength(1);
  });

  it("keeps a failed sweep from failing the stack's change hook", () => {
    const { pages, store } = make();
    pages.gather("task-1", { cardIds: ["card-a"], title: "Review" });
    now += 7 * 24 * 60 * 60 * 1000;
    store.end = () => {
      throw new Error("disk full");
    };
    let ran = false;
    expect(() => pages.alongside(() => (ran = true))()).not.toThrow();
    expect(ran).toBe(true);
  });
});
