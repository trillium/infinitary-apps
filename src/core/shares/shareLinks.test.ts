import { join } from "node:path";
import type { Card, CardAnswer } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import { SHARE_CARD_FIELDS } from "@shared/shareLinks";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { ShareLinks } from "./shareLinks";
import type { SharedCard } from "./shareServer";

/**
 * Intent: the captain's approved share-links plan (part 1) and their answers
 * on it. A proposal only puts up the share card, which lists what the link
 * shows, preset to the card with its thread and reports and to lasting until
 * removed; only Create link makes a link, with the name, depth and length the
 * captain chose there; Remove ends it at once; the app's own notices are never
 * shared.
 */

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 11, 6, 17, 0);

type RaisedCard = Omit<Card, "author" | "priority" | "status" | "createdAt" | "replies">;

const garden = { id: "proj-garden", key: "GAR", name: "Garden planner" };
const cards: SharedCard[] = [
  {
    id: "card-beds-plan",
    taskId: "task-beds",
    author: "crewmate",
    title: "Three beds fit along the south fence",
    open: true,
    at: START,
    body: "<p>Each bed is 1.2 m wide.</p>",
  },
  {
    id: "app-allowance-beds",
    taskId: "task-beds",
    author: "host",
    title: "Your Claude allowance resets at 9 PM",
    open: true,
    at: START,
    body: "<p>Work waits until then.</p>",
  },
];

const made: ShareLinks[] = [];
afterEach(() => {
  for (const shares of made.splice(0)) shares.close();
});

function sharing() {
  let clock = START;
  const raised: RaisedCard[] = [];
  const shares = new ShareLinks({
    file: join(scratchDir("share-links-"), "share-links.json"),
    port: 0,
    now: () => clock,
    reads: {
      project: (id) => (id === garden.id ? garden : undefined),
      tasks: () => [
        {
          id: "task-beds",
          key: "GAR-3",
          title: "Plan the raised beds",
          status: "active",
          projectId: garden.id,
        },
      ],
      task: (id) =>
        id === "task-beds"
          ? {
              id,
              key: "GAR-3",
              title: "Plan the raised beds",
              status: "active",
              projectId: garden.id,
            }
          : undefined,
      cardHeads: (taskId) => cards.filter((card) => card.taskId === taskId),
      cardHead: (id) => cards.find((card) => card.id === id),
      card: (id) => cards.find((card) => card.id === id),
      thread: () => [],
      reports: () => [],
      picture: async () => undefined,
    },
    projects: {
      byKey: (key) => (key === garden.key ? garden : undefined),
      get: (id) => (id === garden.id ? garden : undefined),
    },
    raiseCard: (card) => raised.push(card),
  });
  made.push(shares);
  const createArg = (card: RaisedCard) => {
    const create = card.actions?.find((action) => action.id === "create");
    if (create?.effect?.kind !== "host") throw new Error("The share card has no Create link");
    return create.effect.arg;
  };
  return {
    shares,
    raised,
    createArg,
    setClock: (at: number) => {
      clock = at;
    },
  };
}

const answer = (name: string, value: string): CardAnswer => ({
  name,
  values: [value],
  changed: true,
});

describe("proposing a link", () => {
  it("puts up the share card naming the project, preset to the thread and until removed", () => {
    const at = sharing();
    at.shares.propose({ project: "GAR", forWhom: "Robin" });
    const card = at.raised[0];
    expect(card?.title).toBe("Share Garden planner by a read-only link");
    expect(card?.body).toContain("Garden planner (GAR)");
    expect(card?.body).toContain('value="Robin"');
    expect(card?.body).toMatch(/name="depth" value="thread" checked/);
    expect(card?.body).toMatch(/name="lasts" value="until-removed" checked/);
    expect(card?.actions?.map((action) => [action.id, action.effect])).toEqual([
      ["create", expect.objectContaining({ kind: "host", op: "create-share-link" })],
      ["not-now", expect.objectContaining({ kind: "host", op: "decline-share-link" })],
    ]);
    expect(at.shares.view().links).toEqual([]);
  });

  it("refuses a project or card that does not exist, and the app's own notices", () => {
    const at = sharing();
    expect(() => at.shares.propose({ project: "NOPE" })).toThrow(/NOPE/);
    expect(() => at.shares.propose({ cards: ["card-gone"] })).toThrow(/card-gone/);
    expect(() => at.shares.propose({ cards: ["card-beds-plan", "app-allowance-beds"] })).toThrow(
      /app-allowance-beds/,
    );
    expect(() => at.shares.propose({ project: "GAR", cards: ["card-beds-plan"] })).toThrow();
    expect(at.raised).toEqual([]);
  });
});

describe("Create link", () => {
  it("keeps the name, depth and length the captain chose on the card", () => {
    const at = sharing();
    at.shares.propose({ cards: ["card-beds-plan"] });
    const arg = at.createArg(at.raised[0] as RaisedCard);
    at.shares.create(arg, [
      answer(SHARE_CARD_FIELDS.forWhom, "  Robin from the allotment  "),
      answer(SHARE_CARD_FIELDS.depth, "card"),
      answer(SHARE_CARD_FIELDS.lasts, "week"),
    ]);
    expect(at.shares.view().links).toEqual([
      expect.objectContaining({
        forWhom: "Robin from the allotment",
        scope: {
          kind: "cards",
          cards: [{ id: "card-beds-plan", title: "Three beds fit along the south fence" }],
        },
        depth: "card",
        createdAt: START,
        endsAt: START + 7 * DAY,
        ended: false,
        opens: 0,
      }),
    ]);
  });

  it("makes a link with the thread that lasts until removed when the card's choices are left alone", () => {
    const at = sharing();
    at.shares.propose({ project: "GAR" });
    at.shares.create(at.createArg(at.raised[0] as RaisedCard), []);
    expect(at.shares.view().links).toEqual([
      expect.objectContaining({
        forWhom: m.shareSomeoneOutside(),
        scope: { kind: "project", projectId: garden.id, key: "GAR", name: "Garden planner" },
        depth: "thread",
        endsAt: null,
      }),
    ]);
  });

  it("makes nothing from a click whose offer is not the card's", () => {
    const at = sharing();
    at.shares.create(undefined, []);
    at.shares.create("not json", []);
    at.shares.create(JSON.stringify({ scope: { kind: "everything" } }), []);
    expect(at.shares.view().links).toEqual([]);
  });
});

describe("a made link", () => {
  it("opens at its copied address, shows ended past its end, and Remove stops it at once", async () => {
    const at = sharing();
    at.shares.propose({ project: "GAR" });
    const arg = at.createArg(at.raised[0] as RaisedCard);
    at.shares.create(arg, [answer(SHARE_CARD_FIELDS.lasts, "day")]);
    at.shares.create(arg, []);
    const [lasting, ending] = at.shares
      .view()
      .links.sort((a, b) => (a.endsAt === null ? -1 : b.endsAt === null ? 1 : 0));
    if (!lasting || !ending) throw new Error("Two links were made");
    const address = await at.shares.link(ending.id);
    expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/s\/[A-Za-z0-9_-]{43}\/$/);
    expect((await fetch(address)).status).toBe(200);
    at.setClock(START + DAY);
    expect(at.shares.view().links.find((link) => link.id === ending.id)?.ended).toBe(true);
    expect((await fetch(address)).status).toBe(404);
    const kept = await at.shares.link(lasting.id);
    expect((await fetch(kept)).status).toBe(200);
    const left = await at.shares.remove(lasting.id);
    expect(left.links.map((link) => link.id)).toEqual([ending.id]);
    await expect(fetch(kept)).rejects.toThrow();
  });
});
