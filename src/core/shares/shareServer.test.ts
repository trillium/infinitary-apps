import { join } from "node:path";
import { cardPictureUrl } from "@shared/cardPictures";
import { SHARE_BODY_CSP, SHARE_PAGE_CSP } from "@shared/plugins/containment";
import { type ShareDepth, type ShareScope, shareLinkPath } from "@shared/shareLinks";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { SharedMessage, SharedReport, SharedTask } from "./sharePage";
import { type SharedCard, type SharedCardHead, ShareServer } from "./shareServer";
import { ShareStore } from "./shareStore";

/**
 * Intent: the captain's approved share-links plan (part 1) and their answers
 * on it - a read-only link to one project or picked cards for someone
 * outside, showing each card with its thread and its task's reports, new
 * cards in a shared project appearing as they come, lasting until removed and
 * ending at once on Remove. The plan's own limits: nothing outside the link
 * answers, the app's own notices are never shown, and pages and card bodies
 * carry no script.
 */

const HOUR = 60 * 60 * 1000;
const START = Date.UTC(2026, 11, 6, 17, 0);

const BEDS_PICTURE = "task-beds-0123456789abcdef0123456789abcdef.png";
const SHED_PICTURE = "task-beds-fedcba9876543210fedcba9876543210.png";
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

type Task = SharedTask & { projectId: string | null };

function garden() {
  const projects = [
    { id: "proj-garden", key: "GAR", name: "Garden planner" },
    { id: "proj-budget", key: "BUD", name: "Household budget" },
  ];
  const tasks: Task[] = [
    {
      id: "task-beds",
      key: "GAR-3",
      title: "Plan the raised beds",
      status: "active",
      projectId: "proj-garden",
    },
    {
      id: "task-water",
      key: "GAR-4",
      title: "Set the watering schedule",
      status: "done",
      projectId: "proj-garden",
    },
    {
      id: "task-rent",
      key: "BUD-1",
      title: "Split the rent",
      status: "open",
      projectId: "proj-budget",
    },
  ];
  const cards: SharedCard[] = [
    {
      id: "card-beds-plan",
      taskId: "task-beds",
      author: "crewmate",
      title: "Three beds fit along the south fence",
      open: true,
      at: START,
      body: `<p>Each bed is 1.2 m wide, with a 60 cm path between them.</p><img src="${cardPictureUrl(BEDS_PICTURE.replace(".png", ""), "png")}" alt="The fence with three beds marked">`,
    },
    {
      id: "card-water-done",
      taskId: "task-water",
      author: "firstmate",
      title: "Watering runs at 7 AM",
      open: false,
      at: START + HOUR,
      body: "<p>The timer waters every bed for ten minutes.</p>",
    },
    {
      id: "app-allowance-beds",
      taskId: "task-beds",
      author: "host",
      title: "Your Claude allowance resets at 9 PM",
      open: true,
      at: START + 2 * HOUR,
      body: "<p>Work on this computer waits until then.</p>",
    },
    {
      id: "card-rent",
      taskId: "task-rent",
      author: "crewmate",
      title: "Rent splits 60 to 40",
      open: true,
      at: START,
      body: "<p>By room size.</p>",
    },
  ];
  const threads: Record<string, SharedMessage[]> = {
    "card-beds-plan": [
      { who: "captain", text: "Can we fit a fourth bed?", at: START + HOUR },
      { who: "crewmate", text: "Not without moving the shed.", at: START + 2 * HOUR },
    ],
  };
  const reports: Record<string, SharedReport[]> = {
    "task-beds": [{ at: START + 3 * HOUR, text: "Measured the fence at 4.1 m." }],
  };
  const pictures: Record<string, Buffer> = { [BEDS_PICTURE]: PNG, [SHED_PICTURE]: PNG };
  const head = ({ body: _body, ...card }: SharedCard): SharedCardHead => card;
  const bodiesRead: string[] = [];
  return {
    projects,
    tasks,
    cards,
    bodiesRead,
    reads: {
      project: (id: string) => projects.find((project) => project.id === id),
      tasks: (projectId: string) => tasks.filter((task) => task.projectId === projectId),
      task: (id: string) => tasks.find((task) => task.id === id),
      cardHeads: (taskId: string) =>
        cards
          .filter((card) => card.taskId === taskId)
          .sort((a, b) => b.at - a.at)
          .map(head),
      cardHead: (id: string) => {
        const card = cards.find((entry) => entry.id === id);
        return card ? head(card) : undefined;
      },
      card: (id: string) => {
        bodiesRead.push(id);
        return cards.find((card) => card.id === id);
      },
      thread: (id: string) => threads[id] ?? [],
      reports: (taskId: string) => reports[taskId] ?? [],
      picture: async (name: string) => pictures[name],
    },
  };
}

const servers: ShareServer[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function sharing() {
  const world = garden();
  const store = new ShareStore(join(scratchDir("share-server-"), "share-links.json"));
  let clock = START;
  const server = new ShareServer({ store, reads: world.reads, now: () => clock });
  servers.push(server);
  const port = await server.listen(0);
  const link = (scope: ShareScope, depth: ShareDepth = "thread", endsAt: number | null = null) =>
    store.add({ scope, forWhom: "Robin from the allotment", depth, endsAt, at: clock });
  const get = (path: string, init: RequestInit = {}) =>
    fetch(`http://127.0.0.1:${port}${path}`, { redirect: "manual", ...init });
  const text = async (path: string) => {
    const response = await get(path);
    return { status: response.status, body: await response.text() };
  };
  return {
    ...world,
    store,
    link,
    get,
    text,
    setClock: (at: number) => {
      clock = at;
    },
  };
}

const project = { kind: "project", projectId: "proj-garden" } as const;

describe("a project link", () => {
  it("lists its project's tasks and the crew's and first mate's cards, and answers nothing else", async () => {
    const at = await sharing();
    const base = shareLinkPath(at.link(project).key);
    const front = await at.text(base);
    expect(front.status).toBe(200);
    expect(front.body).toContain("Plan the raised beds");
    expect(front.body).toContain("Three beds fit along the south fence");
    expect(front.body).toContain("Watering runs at 7 AM");
    expect(front.body).not.toContain("Split the rent");
    expect(front.body).not.toContain("Rent splits 60 to 40");
    expect(front.body).not.toContain("allowance resets");
    expect((await at.get(`${base}c/card-beds-plan`)).status).toBe(200);
    expect((await at.get(`${base}c/card-rent`)).status).toBe(404);
    expect((await at.get(`${base}b/card-rent`)).status).toBe(404);
    expect((await at.get(`${base}t/task-rent`)).status).toBe(404);
    expect((await at.get(`${base}c/app-allowance-beds`)).status).toBe(404);
    expect((await at.get(`${base}b/app-allowance-beds`)).status).toBe(404);
  });

  it("shows a card added to the project on the next request", async () => {
    const at = await sharing();
    const base = shareLinkPath(at.link(project).key);
    expect((await at.text(base)).body).not.toContain("Mulch arrives Friday");
    at.cards.push(
      {
        id: "card-mulch",
        taskId: "task-water",
        author: "crewmate",
        title: "Mulch arrives Friday",
        open: true,
        at: START + 5 * HOUR,
        body: "<p>Two bags.</p>",
      },
      {
        id: "card-deposit",
        taskId: "task-rent",
        author: "crewmate",
        title: "Deposit comes back in March",
        open: true,
        at: START + 5 * HOUR,
        body: "<p>Less the cleaning fee.</p>",
      },
    );
    const front = (await at.text(base)).body;
    expect(front).toContain("Mulch arrives Friday");
    expect(front).not.toContain("Deposit comes back in March");
    expect((await at.get(`${base}c/card-mulch`)).status).toBe(200);
  });

  it("answers its bare address with a move to the address ending in a slash", async () => {
    const at = await sharing();
    const key = at.link(project).key;
    const response = await at.get(`/s/${key}`);
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(`${key}/`);
  });
});

describe("a link's depth", () => {
  it("shows a card's thread and its task's reports only at thread depth", async () => {
    const at = await sharing();
    const thread = shareLinkPath(at.link(project, "thread").key);
    const card = shareLinkPath(at.link(project, "card").key);
    const threadCard = (await at.text(`${thread}c/card-beds-plan`)).body;
    expect(threadCard).toContain("Can we fit a fourth bed?");
    expect(threadCard).toContain("Not without moving the shed.");
    expect((await at.text(`${thread}t/task-beds`)).body).toContain("Measured the fence at 4.1 m.");
    const plainCard = await at.text(`${card}c/card-beds-plan`);
    expect(plainCard.status).toBe(200);
    expect(plainCard.body).not.toContain("Can we fit a fourth bed?");
    expect((await at.text(`${card}t/task-beds`)).body).not.toContain("Measured the fence");
    expect((await at.text(`${card}b/card-beds-plan`)).body).toContain("Each bed is 1.2 m wide");
  });

  it("lists only titles at titles depth and opens no card", async () => {
    const at = await sharing();
    const base = shareLinkPath(at.link(project, "titles").key);
    const front = (await at.text(base)).body;
    expect(front).toContain("Three beds fit along the south fence");
    expect(front).not.toContain('href="c/');
    expect((await at.get(`${base}c/card-beds-plan`)).status).toBe(404);
    expect((await at.get(`${base}b/card-beds-plan`)).status).toBe(404);
  });

  it("shows a card's body as a page of its own with no buttons", async () => {
    const at = await sharing();
    const base = shareLinkPath(at.link(project).key);
    const page = (await at.text(`${base}c/card-beds-plan`)).body;
    expect(page).toContain('src="../b/card-beds-plan"');
    expect(page).not.toContain("<button");
    expect(page).not.toContain("<script");
    const body = (await at.text(`${base}b/card-beds-plan`)).body;
    expect(body).toContain("Each bed is 1.2 m wide");
    expect(body).toContain(`src="../p/card-beds-plan/${BEDS_PICTURE}"`);
  });
});

describe("a picked-cards link", () => {
  it("shows only its cards and the tasks they belong to", async () => {
    const at = await sharing();
    const base = shareLinkPath(at.link({ kind: "cards", cards: ["card-water-done"] }).key);
    const front = (await at.text(base)).body;
    expect(front).toContain("Watering runs at 7 AM");
    expect(front).not.toContain("Three beds fit");
    expect((await at.get(`${base}c/card-water-done`)).status).toBe(200);
    expect((await at.get(`${base}c/card-beds-plan`)).status).toBe(404);
    expect((await at.get(`${base}b/card-beds-plan`)).status).toBe(404);
    expect((await at.get(`${base}t/task-beds`)).status).toBe(404);
    const task = await at.text(`${base}t/task-water`);
    expect(task.status).toBe(200);
    expect(task.body).toContain("Watering runs at 7 AM");
  });
});

describe("a link's lists", () => {
  // The share-links review: anyone holding a link may reload its pages at
  // will, so a list reads row facts only and a body only for that card's page.
  it("build the front page and a task's page without reading any card's body", async () => {
    const at = await sharing();
    const projectBase = shareLinkPath(at.link(project).key);
    const pickedBase = shareLinkPath(at.link({ kind: "cards", cards: ["card-water-done"] }).key);
    expect((await at.text(projectBase)).body).toContain("Three beds fit along the south fence");
    expect((await at.text(`${projectBase}t/task-beds`)).body).toContain(
      "Three beds fit along the south fence",
    );
    expect((await at.text(pickedBase)).body).toContain("Watering runs at 7 AM");
    expect((await at.text(`${pickedBase}t/task-water`)).body).toContain("Watering runs at 7 AM");
    expect((await at.get(`${projectBase}c/card-rent`)).status).toBe(404);
    expect(at.bodiesRead).toEqual([]);
    expect((await at.get(`${projectBase}c/card-beds-plan`)).status).toBe(200);
    expect(at.bodiesRead).toEqual(["card-beds-plan"]);
  });
});

describe("a link's pictures", () => {
  it("serves only the pictures its card's body names, by that card's path", async () => {
    const at = await sharing();
    const base = shareLinkPath(at.link(project).key);
    const named = await at.get(`${base}p/card-beds-plan/${BEDS_PICTURE}`);
    expect(named.status).toBe(200);
    expect(named.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await named.arrayBuffer())).toEqual(PNG);
    expect((await at.get(`${base}p/card-beds-plan/${SHED_PICTURE}`)).status).toBe(404);
    expect((await at.get(`${base}p/card-water-done/${BEDS_PICTURE}`)).status).toBe(404);
    expect((await at.get(`${base}p/card-beds-plan/..%2F..%2Fshare-links.json`)).status).toBe(404);
  });
});

describe("a link's answers", () => {
  it("carry the page and body policies with no referrer, sniffing or caching", async () => {
    const at = await sharing();
    const base = shareLinkPath(at.link(project).key);
    const front = await at.get(base);
    expect(front.headers.get("content-security-policy")).toBe(SHARE_PAGE_CSP);
    expect(front.headers.get("referrer-policy")).toBe("no-referrer");
    expect(front.headers.get("x-content-type-options")).toBe("nosniff");
    expect(front.headers.get("cache-control")).toBe("no-store");
    const body = await at.get(`${base}b/card-beds-plan`);
    expect(body.headers.get("content-security-policy")).toBe(SHARE_BODY_CSP);
    const missing = await at.get(`${base}c/card-rent`);
    expect(missing.headers.get("content-security-policy")).toBe(SHARE_PAGE_CSP);
  });

  it("refuse anything but reading", async () => {
    const at = await sharing();
    const base = shareLinkPath(at.link(project).key);
    expect((await at.get(base, { method: "POST", body: "{}" })).status).toBe(405);
    expect((await at.get(base, { method: "DELETE" })).status).toBe(405);
  });
});

describe("a link that opens nothing", () => {
  it("answers the same 404 once removed, past its end, or for a wrong or malformed key", async () => {
    const at = await sharing();
    const kept = at.link(project);
    const removed = at.link(project);
    const ending = at.link(project, "thread", START + 24 * HOUR);
    const wrong = await at.text(shareLinkPath(`${"A".repeat(42)}B`));
    expect(wrong.status).toBe(404);
    expect((await at.get(shareLinkPath(removed.key))).status).toBe(200);
    at.store.remove(removed.id);
    expect(await at.text(shareLinkPath(removed.key))).toEqual(wrong);
    expect((await at.get(shareLinkPath(ending.key))).status).toBe(200);
    at.setClock(START + 24 * HOUR);
    expect(await at.text(shareLinkPath(ending.key))).toEqual(wrong);
    expect(await at.text(`${shareLinkPath(ending.key)}c/card-beds-plan`)).toEqual(wrong);
    expect((await at.get(shareLinkPath(kept.key))).status).toBe(200);
    expect(await at.text("/s/short/")).toEqual(wrong);
    expect(await at.text("/")).toEqual(wrong);
  });
});

describe("a link's opens", () => {
  it("counts each read of its front page, and nothing else", async () => {
    const at = await sharing();
    const link = at.link(project);
    const base = shareLinkPath(link.key);
    await at.get(base);
    at.setClock(START + HOUR);
    await at.get(base);
    await at.get(base, { method: "HEAD" });
    await at.get(`${base}c/card-beds-plan`);
    await at.get(`${base}c/card-rent`);
    await at.get(shareLinkPath(`${"A".repeat(42)}B`));
    expect(at.store.get(link.id)).toMatchObject({ opens: 2, lastOpenedAt: START + HOUR });
  });
});
