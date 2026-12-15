import { describe, expect, it } from "vitest";
import {
  type BoardPlaces,
  drawnOrder,
  entryProject,
  listGroups,
  listOrder,
  steppedRow,
} from "./cardListGroups";

// FORK-494, the captain's ask for "filtered or per-project card lists in the
// web view": the list groups its rows under each project while they are
// about two projects or more, and every key steps through them as drawn.
// The captain's answer on FORK-534: a first mate card sits under the first
// project its row names.

/** A website, an app and a lab project's tasks, as the board places them. */
const PROJECTS = new Map([
  ["web-1", "project-web"],
  ["web-2", "project-web"],
  ["inf-1", "project-inf"],
  ["inf-2", "project-inf"],
  ["lab-1", "project-lab"],
]);
const LISTED = new Set(PROJECTS.values());
const BOARD: BoardPlaces = {
  projectOf: (taskId) => PROJECTS.get(taskId) ?? null,
  lists: (projectId) => LISTED.has(projectId),
};
/** The board before its first read: it places no task and lists no project. */
const UNREAD: BoardPlaces = { projectOf: () => null, lists: () => false };

/** The projects a first mate card's row names, as the host stamps them from its tasks. */
const WEB = { projectId: "project-web", key: "WEB", taskId: "web-2" };
const INF = { projectId: "project-inf", key: "INF", taskId: "inf-2" };

/** The stack's order: the most urgent first, a first mate card about no task third. */
const STACK = [
  { taskId: "web-1" },
  { taskId: "inf-1" },
  {},
  { taskId: "lab-1" },
  { taskId: "inf-2" },
  { taskId: "web-2" },
];

describe("the card list's project groups", () => {
  it("groups the rows by project in the order of each project's most urgent card", () => {
    expect(listGroups(STACK.map((entry) => entryProject(entry, BOARD)))).toEqual([
      { projectId: "project-web", indices: [0, 5] },
      { projectId: "project-inf", indices: [1, 4] },
      { projectId: null, indices: [2] },
      { projectId: "project-lab", indices: [3] },
    ]);
  });

  it("draws no groups while the rows are about one project, with or without rows about none", () => {
    expect(listGroups(["project-web", null, "project-web"])).toBeNull();
    expect(listGroups([null, null])).toBeNull();
    expect(listGroups([])).toBeNull();
  });

  it("places a held view by the task it shows, and a task the board does not place nowhere", () => {
    expect(entryProject({ recordTaskId: "inf-1" }, BOARD)).toBe("project-inf");
    expect(entryProject({ browserTaskId: "web-2" }, BOARD)).toBe("project-web");
    expect(entryProject({ crewmateTaskId: "lab-1" }, BOARD)).toBe("project-lab");
    expect(entryProject({ taskId: "closed-long-ago" }, BOARD)).toBeNull();
    expect(entryProject({}, BOARD)).toBeNull();
  });

  it("places a first mate card under the first project its row names", () => {
    expect(entryProject({ projects: [WEB, INF] }, BOARD)).toBe("project-web");
    // Its own task closed: the board lists only open tasks, and its row still names the project.
    expect(entryProject({ taskId: "closed-long-ago", projects: [INF] }, BOARD)).toBe("project-inf");
  });

  it("draws no group for a project the board does not list, as before its first read", () => {
    expect(listOrder([{ projects: [WEB] }, { projects: [INF] }], UNREAD).groups).toBeNull();
  });

  it("keeps the stack's order where there are no groups", () => {
    expect(drawnOrder(3, null)).toEqual([0, 1, 2]);
  });
});

describe("stepping through the grouped list", () => {
  const { order } = listOrder(STACK, BOARD);

  it("draws the website's two rows, then the app's, the first mate's and the lab's", () => {
    expect(order).toEqual([0, 5, 1, 4, 2, 3]);
  });

  it("moves down and up in the drawn order, going round past either end", () => {
    expect(steppedRow(order, 0, 1)).toBe(5);
    expect(steppedRow(order, 5, 1)).toBe(1);
    expect(steppedRow(order, 1, -1)).toBe(5);
    expect(steppedRow(order, 3, 1)).toBe(0);
    expect(steppedRow(order, 0, -1)).toBe(3);
  });

  it("lights the first drawn row from a row the order does not hold", () => {
    expect(steppedRow(order, 9, 1)).toBe(0);
  });
});
