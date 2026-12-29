import type { CardSearchRequest } from "@shared/cardSearch";
import type { Card } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { selectEndedCards } from "../storage/cardSelection";
import { CardStore } from "../storage/cardStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { CardSearch } from "./cardSearch";

/**
 * Intent (FORK-697): the card search answers open and ended cards together,
 * newest first, a page at a time with none lost or repeated, over the real
 * stores. The whole journey through a connected program is
 * src/core/axi/connectorLauncher.test.ts's.
 */

const NOON = new Date(2026, 11, 10, 12).getTime();
const MINUTE = 60_000;

let db: ReturnType<typeof freshDatabase>;
let store: CardStore;
let tasks: TaskService;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOON });
  db = freshDatabase();
  store = new CardStore(db);
  tasks = new TaskService({ db });
});
afterEach(() => {
  vi.useRealTimers();
  db.close();
});

/** A card raised `at` minutes past noon, and ended at `endedAt` when one is given. */
function raise(id: string, at: number, endedAt?: number, more: Partial<Card> = {}): void {
  store.upsert({
    id,
    author: "crewmate",
    priority: 30,
    title: `Review ${id}`,
    meta: "crewmate 1",
    body: "<p>Ready to read.</p>",
    actions: [],
    status: "ready",
    createdAt: NOON + at * MINUTE,
    ...more,
  });
  if (endedAt === undefined) return;
  vi.setSystemTime(NOON + endedAt * MINUTE);
  store.resolve(id, "close");
}

const search = (reader?: ConstructorParameters<typeof CardSearch>[0]["reader"]) =>
  new CardSearch({ db, tasks, stack: () => store.listOpen(), reader });

async function pages(request: CardSearchRequest, on = search()): Promise<string[][]> {
  const read: string[][] = [];
  let cursor: string | undefined;
  do {
    const answer = await on.search({ ...request, ...(cursor ? { cursor } : {}) });
    read.push(answer.cards.map((one) => one.id));
    cursor = answer.next;
  } while (cursor);
  return read;
}

describe("the card search's pages", () => {
  it("merge open cards by when they were raised with ended ones by when they ended, through cards of one moment, and end with no cursor", async () => {
    raise("ended-early", 0, 10);
    raise("open-mid", 15);
    raise("ended-tie-a", 1, 20);
    raise("ended-tie-b", 2, 20);
    raise("open-tie", 20);
    raise("ended-late", 3, 30);
    expect(await pages({ filter: { status: "all" }, limit: 2 })).toEqual([
      ["ended-late", "open-tie"],
      ["ended-tie-b", "ended-tie-a"],
      ["open-mid", "ended-early"],
    ]);
  });

  it("reach the oldest match when every read of the history stops after one card", async () => {
    raise("grants-first", 0, 1, { title: "Grants, first pass" });
    for (let n = 0; n < 12; n += 1) raise(`other-${n}`, 2, 3 + n);
    raise("grants-last", 20, 21, { title: "grants, last pass" });
    let reads = 0;
    const oneAtATime = {
      endedCards: async (input: Parameters<typeof selectEndedCards>[1]) => {
        reads += 1;
        let clock = 0;
        return selectEndedCards(db, input, () => {
          clock += 1_000;
          return clock;
        });
      },
    };
    const filter = { status: "closed", title: { contains: "GRANTS" } };
    expect(await pages({ filter, limit: 1 }, search(oneAtATime))).toEqual([
      ["grants-last"],
      ["grants-first"],
    ]);
    expect(reads).toBeGreaterThan(13);
  });

  it("list a card that ends while the history is read once, as ended", async () => {
    raise("leaving", 5);
    const during = {
      endedCards: async (input: Parameters<typeof selectEndedCards>[1]) => {
        if (store.listOpen().length > 0) store.resolve("leaving", "close");
        return selectEndedCards(db, input);
      },
    };
    const { cards } = await search(during).search({ filter: { status: "all" } });
    expect(cards.map((one) => [one.id, one.status])).toEqual([["leaving", "closed"]]);
  });

  it("refuse a cursor sent with another filter, or one the search never gave", async () => {
    raise("one", 0, 1);
    raise("two", 0, 2);
    const { next } = await search().search({ filter: { status: "closed" }, limit: 1 });
    await expect(
      search().search({ filter: { status: "all" }, limit: 1, cursor: next }),
    ).rejects.toThrow("cursor belongs to another filter");
    await expect(
      search().search({ filter: { status: "closed" }, cursor: "page-2" }),
    ).rejects.toThrow("cursor is not one this search gave");
  });
});

describe("what the card search reads of a card", () => {
  it("matches the words a person reads in the body, across its markup and entities, and never its tags", async () => {
    raise("words", 0, 1, {
      body: '<p class="panel">It&rsquo;s ready to <b>mer</b>ge\n  today.</p><svg><text>panel</text></svg>',
    });
    raise("open-words", 2, undefined, { body: "<p>it's  ready to merge today</p>" });
    const named = (contains: string) => ({ status: "all", body: { contains } });
    expect(await pages({ filter: named("IT'S READY to merge today") })).toEqual([
      ["open-words", "words"],
    ]);
    expect(await pages({ filter: named("panel") })).toEqual([[]]);
  });

  it("counts a thread line as a change and being seen as none", async () => {
    raise("spoken", 0, 1);
    raise("seen", 0, 2);
    const late = NOON + 60 * MINUTE;
    store.appendMessage({ cardId: "spoken", who: "captain", text: "Thanks", at: late });
    store.observe({
      id: "sighting",
      kind: "seen",
      cardId: "seen",
      lifecycleId: "l1",
      at: late,
      actor: "frame",
      source: "chrome",
      payload: {},
    });
    const { cards } = await search().search({
      filter: { status: "closed", updated: { after: new Date(NOON + 30 * MINUTE).toISOString() } },
    });
    expect(cards).toEqual([expect.objectContaining({ id: "spoken", updated: late })]);
  });

  // docs/connector.md, "A client of one project": such a program's card reads leave out the thread.
  it("tells a program limited to one project nothing of when someone wrote in a thread", async () => {
    tasks.projects.ensureForRepo({ id: "repo-harbour", name: "harbour" });
    const project = tasks.projects.byKeyOrName("harbour")?.id ?? "";
    seedTask(tasks, { id: "paint", title: "Paint", status: "running", repoId: "repo-harbour" });
    raise("paint-open", 3, undefined, { taskId: "paint" });
    raise("paint-ended", 1, 2, { taskId: "paint" });
    for (const cardId of ["paint-open", "paint-ended"])
      store.appendMessage({ cardId, who: "captain", text: "Thanks", at: NOON + 60 * MINUTE });
    const within = { project, open: ["paint-open"] };
    const { cards } = await search().search({ filter: { status: "all" }, within });
    expect(cards.map((one) => [one.id, one.updated])).toEqual([
      ["paint-open", NOON + 3 * MINUTE],
      ["paint-ended", NOON + 2 * MINUTE],
    ]);
    const late = {
      status: "all",
      updated: { after: new Date(NOON + 30 * MINUTE).toISOString() },
    };
    expect(await pages({ filter: late, within })).toEqual([[]]);
    expect(await pages({ filter: late })).toEqual([["paint-open", "paint-ended"]]);
  });

  it("finds a project's cards by its key or name, open and ended, and refuses a project or task it does not know", async () => {
    tasks.projects.ensureForRepo({ id: "repo-harbour", name: "harbour" });
    const key = tasks.projects.byKeyOrName("harbour")?.key;
    seedTask(tasks, { id: "paint", title: "Paint", status: "running", repoId: "repo-harbour" });
    raise("paint-open", 0, undefined, { taskId: "paint" });
    raise("paint-ended", 1, 2, { taskId: "paint" });
    raise("elsewhere", 3, 4);
    for (const project of ["Harbour", key])
      expect(await pages({ filter: { status: "all", project } })).toEqual([
        ["paint-ended", "paint-open"],
      ]);
    await expect(search().search({ filter: { project: "quay" } })).rejects.toThrow(
      "No project quay",
    );
    await expect(search().search({ filter: { task: "NOPE-404" } })).rejects.toThrow(
      "No task NOPE-404",
    );
  });
});

/**
 * Intent (the approved screen-steps plan, FORK-1511): a card search with
 * `screen_step` returns only the cards marked for the captain's screen, open
 * and ended, by place, and each row carries its step.
 */
describe("searching by screen step", () => {
  const signIn = {
    where: "task browser",
    kind: "sign-in" as const,
    open: "https://github.com",
    whyOnlyYou: "Only you hold the password",
  };
  const secrets = {
    where: "MacBook",
    kind: "secrets" as const,
    whyOnlyYou: "Only you tick what moves into Secrets",
  };

  it("finds only the marked cards, open and ended, and carries each one's step on its row", async () => {
    raise("plain-open", 1);
    raise("sign-in-open", 2, undefined, { screenStep: signIn });
    raise("secrets-ended", 3, 10, { screenStep: secrets });
    raise("plain-ended", 4, 11);
    const answer = await search().search({ filter: { status: "all", screen_step: true } });
    expect(answer.cards.map((one) => [one.id, one.screenStep])).toEqual([
      ["secrets-ended", secrets],
      ["sign-in-open", signIn],
    ]);
  });

  it("narrows to a place, in any case, for open and ended cards alike", async () => {
    raise("sign-in-open", 2, undefined, { screenStep: signIn });
    raise("secrets-ended", 3, 10, { screenStep: secrets });
    const at = async (where: string) =>
      (await search().search({ filter: { status: "all", screen_step: { where } } })).cards.map(
        (one) => one.id,
      );
    expect(await at("macbook")).toEqual(["secrets-ended"]);
    expect(await at("Task Browser")).toEqual(["sign-in-open"]);
    expect(await at("ultra")).toEqual([]);
  });
});
