import type { PanelProject, PanelTaskBoard, PanelTaskRow } from "@infinitary/contracts";
import { describe, expect, it } from "vitest";
import { heldBackOf, pageOf, projectCardOf, railProjectsOf, SECTION_PAGE } from "./projects";

/**
 * A project's card and the Projects rail list, read off the board a panel
 * reads (./projects.ts). The captain's ask, "having a card to go to for the
 * actual project would be great", and the approved plan (FORK-1282): each
 * section groups by the board's own rule, held-back work counts the live
 * tasks a task's finishing frees through blocks, and the rail lists the
 * projects with open work, most waiting on you first.
 */

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 23, 19, 17);

function task(overrides: Partial<PanelTaskRow> & Pick<PanelTaskRow, "id" | "key">): PanelTaskRow {
  return {
    projectId: "p-poster",
    parentId: null,
    kind: "work",
    title: `Task ${overrides.key}`,
    goal: null,
    priority: 2,
    status: "active",
    activity: "running",
    closedReason: null,
    startPolicy: "when-ready",
    flags: { blocked: false, held: false, needsYou: false, ready: false },
    blockedBy: [],
    children: { total: 0, closed: 0 },
    assignee: null,
    model: null,
    repo: null,
    outcomeSummary: null,
    waitingCardId: null,
    createdAt: NOW - 10 * DAY,
    updatedAt: NOW - DAY,
    startedAt: null,
    closedAt: null,
    ...overrides,
  };
}

function project(overrides: Partial<PanelProject> & Pick<PanelProject, "id" | "key" | "name">) {
  return {
    repo: { name: `trillium/${overrides.name}` },
    archived: false,
    counts: { needsYou: 0, waitingOnYou: 0, open: 0, active: 0, doneRecent: 0 },
    ...overrides,
  } satisfies PanelProject;
}

const posters = project({ id: "p-poster", key: "BAR", name: "barterboo-posters" });
const infinitary = project({ id: "p-inf", key: "FORK", name: "infinitary-apps-fork" });
const quiet = project({ id: "p-quiet", key: "QUI", name: "quiet-notes" });

const board = (tasks: PanelTaskRow[], projects = [posters, infinitary, quiet]): PanelTaskBoard => ({
  seq: 1,
  at: NOW,
  projects,
  tasks,
});

/** One of each state a project's card sorts, with a blocker that holds three live tasks. */
const tasks = [
  task({ id: "w1", key: "BAR-101", waitingCardId: "card-101", outcomeSummary: "Draft ready." }),
  task({ id: "w2", key: "BAR-102", waitingCardId: "card-102", updatedAt: NOW - 3_600_000 }),
  task({ id: "k1", key: "BAR-110", activity: "idle", updatedAt: NOW - 5 * 3_600_000 }),
  task({ id: "k2", key: "BAR-111", activity: "running", updatedAt: NOW - 9 * 3_600_000 }),
  task({
    id: "q1",
    key: "BAR-120",
    status: "open",
    activity: null,
    blockedBy: ["BAR-133"],
    flags: { blocked: true, held: false, needsYou: false, ready: false },
  }),
  task({ id: "q2", key: "BAR-121", status: "open", activity: null, blockedBy: ["BAR-133"] }),
  task({ id: "b1", key: "BAR-130", status: "open", activity: null, startPolicy: "on-request" }),
  task({
    id: "h1",
    key: "BAR-133",
    status: "open",
    activity: null,
    startPolicy: "on-request",
    createdAt: NOW - 30 * DAY,
  }),
  task({ id: "d1", key: "BAR-90", status: "done", closedAt: NOW - 2 * DAY, activity: null }),
  task({ id: "d2", key: "BAR-91", status: "done", closedAt: NOW - DAY, activity: null }),
  task({ id: "d3", key: "BAR-92", status: "done", closedAt: NOW - 3 * DAY, activity: null }),
  task({ id: "d4", key: "BAR-93", status: "done", closedAt: NOW - 4 * DAY, activity: null }),
  task({ id: "d5", key: "BAR-80", status: "done", closedAt: NOW - 20 * DAY, activity: null }),
  task({ id: "x1", key: "BAR-70", status: "dropped", closedAt: NOW - DAY, activity: null }),
  task({ id: "f1", key: "FORK-5", projectId: "p-inf", status: "open", activity: null }),
];

describe("a project's card", () => {
  const card = projectCardOf(board(tasks), "p-poster");

  it("groups tasks by the board's own rule, working now before idle, newest first", () => {
    expect(card?.waiting.map((row) => row.key)).toEqual(["BAR-102", "BAR-101"]);
    expect(card?.working.map((row) => row.key)).toEqual(["BAR-111", "BAR-110"]);
    expect(card?.next.map((row) => row.key)).toEqual(["BAR-120", "BAR-121", "BAR-133", "BAR-130"]);
  });

  it("counts waiting, working now, open and done in the week from the same groups", () => {
    expect(card?.counts).toEqual({ waiting: 2, workingNow: 1, open: 8, doneWeek: 4 });
  });

  it("lists the newest three of the week's done work, and none closed before it or dropped", () => {
    expect(card?.done.map((row) => row.key)).toEqual(["BAR-91", "BAR-90", "BAR-92"]);
  });

  it("is null for a project the board does not list", () => {
    expect(projectCardOf(board(tasks), "p-gone")).toBeNull();
  });

  it("keeps another project's tasks off the card", () => {
    expect(card?.next.some((row) => row.key === "FORK-5")).toBe(false);
  });
});

describe("what holds work back", () => {
  it("ranks open tasks by the live tasks that wait on them, never counting closed ones", () => {
    const rows = [
      ...tasks,
      task({
        id: "gone",
        key: "BAR-60",
        status: "done",
        closedAt: NOW - DAY,
        blockedBy: ["BAR-133"],
      }),
    ];
    const held = projectCardOf(board(rows), "p-poster")?.holds;
    expect(held?.map((row) => [row.task.key, row.frees, row.freed])).toEqual([
      ["BAR-133", 2, ["BAR-120", "BAR-121"]],
    ]);
  });

  it("counts a waiting task in another project, and names only the three that free the most", () => {
    const blockers = ["BAR-141", "BAR-142", "BAR-143", "BAR-144"].map((key, at) =>
      task({ id: key, key, status: "open", activity: null, createdAt: NOW - (at + 1) * DAY }),
    );
    const waiters = [
      ...["BAR-141", "BAR-141", "BAR-142", "BAR-142", "BAR-143", "BAR-144"].map((key, at) =>
        task({
          id: `w${at}`,
          key: `BAR-15${at}`,
          status: "open",
          activity: null,
          blockedBy: [key],
        }),
      ),
      task({
        id: "other",
        key: "FORK-9",
        projectId: "p-inf",
        status: "open",
        activity: null,
        blockedBy: ["BAR-141"],
      }),
    ];
    const held = heldBackOf(blockers, { tasks: [...blockers, ...waiters] });
    expect(held.map((row) => [row.task.key, row.frees, row.freed])).toEqual([
      ["BAR-141", 3, ["BAR-150", "BAR-151", "FORK-9"]],
      ["BAR-142", 2, ["BAR-152", "BAR-153"]],
      ["BAR-144", 1, ["BAR-155"]],
    ]);
  });

  it("leaves out an open task nothing waits on", () => {
    expect(heldBackOf([tasks[7] as PanelTaskRow], { tasks: [tasks[7] as PanelTaskRow] })).toEqual(
      [],
    );
  });
});

describe("the rail list", () => {
  it("lists projects with open work, most waiting on you first, then by name", () => {
    const rail = railProjectsOf(board(tasks));
    expect(rail.map((row) => [row.project.key, row.counts.waiting, row.counts.open])).toEqual([
      ["BAR", 2, 8],
      ["FORK", 0, 1],
    ]);
  });

  it("leaves out an archived project and one with nothing open", () => {
    const archived = { ...infinitary, archived: true };
    expect(
      railProjectsOf(board(tasks, [posters, archived, quiet])).map((row) => row.project.key),
    ).toEqual(["BAR"]);
  });
});

describe("paging a section as the task board pages a lane", () => {
  const rows = Array.from({ length: 12 }, (_, at) => at);

  it("shows five a page and clamps to the pages there are", () => {
    expect(SECTION_PAGE).toBe(5);
    expect(pageOf(rows, 0)).toEqual({ rows: [0, 1, 2, 3, 4], page: 0, pages: 3 });
    expect(pageOf(rows, 2)).toEqual({ rows: [10, 11], page: 2, pages: 3 });
    expect(pageOf(rows, 9).page).toBe(2);
    expect(pageOf(rows, -1).page).toBe(0);
  });

  it("is one empty page for no rows", () => {
    expect(pageOf([], 0)).toEqual({ rows: [], page: 0, pages: 1 });
  });
});
