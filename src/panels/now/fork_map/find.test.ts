import type { PanelCanvasBox, PanelProjectCanvas } from "@infinitary/contracts";
import { describe, expect, it } from "vitest";
import { findMatches, isHere, marksOf, shownBoxOf } from "./find";
import { chosenAfter, firstChoice, stageAfter } from "./walk";

// FORK-2075: Find and the arrows on the project canvas. Find is one list of
// matches across both levels; the arrows follow a project's wire to its goal
// and step a project's stages.

const box = (
  id: string,
  kind: PanelCanvasBox["kind"],
  x: number,
  y: number,
  more: Partial<PanelCanvasBox> = {},
): PanelCanvasBox => ({
  id,
  kind,
  x,
  y,
  width: 220,
  height: 80,
  stage: null,
  text: id,
  says: [],
  ...more,
});

const base = {
  at: 1,
  on: true,
  refused: null,
  svg: "",
  bounds: { x: 0, y: 0, width: 1, height: 1 },
  frames: [],
  wires: [],
  stages: [],
  inner: [],
  recheck: null,
  finished: "stacked",
} satisfies Partial<PanelProjectCanvas>;

const overview: PanelProjectCanvas = {
  ...base,
  level: "all",
  project: null,
  boxes: [
    box("c-none", "stage", 0, -150, { text: "Not checked yet" }),
    box("c-alpha-1", "stage", 270, -150, { stage: "alpha-1", text: "Alpha 1 Works for you" }),
    box("p-shop", "project", 270, 0, {
      stage: "alpha-1",
      project: "shop",
      text: "storefront SHOP Production Alpha 1\u20031 of 3 pass",
    }),
    box("pg-shop", "goal", 1350, 0, { stage: "release", project: "shop", text: "Goal: Release" }),
    box("p-trail", "project", 0, 96, { project: "trail", text: "trail-maps MAPS Production" }),
    box("pg-trail", "goal", 810, 96, { stage: "beta", project: "trail", text: "Goal: Beta" }),
    box("p-notes", "project", 0, 260, { project: "notes", text: "field-notes NOTE" }),
  ],
  wires: [
    { from: "p-shop", to: "pg-shop", drawn: true },
    { from: "p-trail", to: "pg-trail", drawn: true },
  ],
  inner: [
    {
      project: "shop",
      box: "g-main-journey-works",
      text: "Main journey works fails Chat answers 500.",
    },
    { project: "shop", box: "t-t4", text: "SHOP-4 Choose the checkout wording Waiting on you" },
    {
      project: "shop",
      box: "t-t2",
      stack: "s-g-runs",
      text: "SHOP-2 Document the start steps Done",
    },
    { project: "trail", box: "t-m1", text: "MAPS-1 Draw the checkout map Queued" },
  ],
};

const shop: PanelProjectCanvas = {
  ...base,
  level: "project",
  project: { id: "shop", name: "storefront" },
  boxes: [
    box("now", "now", 0, 0, { stage: "alpha-1" }),
    box("g-runs", "gate", 0, 220, { stage: "alpha-1" }),
    box("t-t1", "task", 0, 360, { stage: "alpha-1", task: "t1", stack: "s-g-runs" }),
    box("g-main-journey-works", "gate", 250, 220, { stage: "alpha-1" }),
    box("t-t4", "task", 250, 340, { stage: "alpha-1", task: "t4" }),
    box("g-saved", "gate", 610, 220, { stage: "alpha-2" }),
    box("g-security", "gate", 970, 220, { stage: "beta" }),
    box("goal", "goal", 970, 0, { stage: "beta" }),
  ],
  wires: [
    { from: "now", to: "goal", drawn: true },
    { from: "g-runs", to: "g-saved", drawn: false },
    { from: "g-saved", to: "g-security", drawn: false },
  ],
  stages: [
    {
      id: "alpha-1",
      name: "Alpha 1",
      passing: 1,
      total: 2,
      now: true,
      frame: "f-alpha-1",
      first: "g-runs",
    },
    {
      id: "alpha-2",
      name: "Alpha 2",
      passing: 0,
      total: 1,
      now: false,
      frame: "f-alpha-2",
      first: "g-saved",
    },
    {
      id: "beta",
      name: "Beta",
      passing: 0,
      total: 1,
      now: false,
      frame: "f-beta",
      first: "g-security",
    },
  ],
};

describe("Find on the project canvas", () => {
  it("matches a key, a title, a gate, a state and a goal across both levels, whatever the case", () => {
    expect(findMatches(overview, "shop-4")).toEqual([{ project: "shop", box: "t-t4" }]);
    expect(findMatches(overview, "CHECKOUT").map((match) => match.box)).toEqual(["t-t4", "t-m1"]);
    expect(findMatches(overview, "main journey")).toEqual([
      { project: "shop", box: "g-main-journey-works" },
    ]);
    expect(findMatches(overview, "fails")).toHaveLength(1);
    expect(findMatches(overview, "goal: beta")).toEqual([{ project: null, box: "pg-trail" }]);
    expect(findMatches(overview, "  ")).toEqual([]);
    expect(findMatches(null, "shop")).toEqual([]);
  });

  it("lists every project's own matches before what is inside the projects", () => {
    const found = findMatches(overview, "shop");
    expect(found.map((match) => [match.project, match.box])).toEqual([
      [null, "p-shop"],
      ["shop", "t-t4"],
      ["shop", "t-t2"],
    ]);
    expect(found.filter((match) => isHere(match, overview))).toHaveLength(1);
    expect(found.filter((match) => isHere(match, shop))).toHaveLength(2);
  });

  it("marks what a project holds inside on every project's canvas", () => {
    const marks = marksOf(findMatches(overview, "checkout"), overview);
    expect([...marks.found]).toEqual([]);
    expect([...marks.inside]).toEqual([
      ["p-shop", 1],
      ["p-trail", 1],
    ]);
  });

  it("shows a match a stack hides on the stack's top card", () => {
    const [hidden] = findMatches(overview, "document the start");
    if (!hidden) throw new Error("no match");
    expect(shownBoxOf(hidden, shop)).toBe("t-t1");
    const marks = marksOf([hidden], shop);
    expect([...marks.found]).toEqual(["t-t1"]);
    expect([...marks.hidden]).toEqual(["t-t1"]);
    // Opened, the card stands for itself.
    const opened = {
      ...shop,
      boxes: [...shop.boxes, box("t-t2", "task", 0, 460, { stack: "s-g-runs" })],
    };
    expect(shownBoxOf(hidden, opened)).toBe("t-t2");
    expect([...marksOf([hidden], opened).hidden]).toEqual([]);
  });

  it("shows nothing of another project's match on a project's canvas", () => {
    const [elsewhere] = findMatches(overview, "maps-1");
    if (!elsewhere) throw new Error("no match");
    expect(shownBoxOf(elsewhere, shop)).toBeNull();
    expect(shownBoxOf(elsewhere, overview)).toBe("p-trail");
  });
});

describe("the arrows on every project's canvas", () => {
  it("start on the first project", () => {
    expect(firstChoice(overview)).toBe("p-shop");
  });

  it("go right and left along a project's wire to its goal", () => {
    expect(chosenAfter(overview, "p-shop", "ArrowRight")).toBe("pg-shop");
    expect(chosenAfter(overview, "pg-shop", "ArrowLeft")).toBe("p-shop");
    expect(chosenAfter(overview, "p-trail", "ArrowRight")).toBe("pg-trail");
  });

  it("go down and up through the projects row by row, whichever column each stands in", () => {
    expect(chosenAfter(overview, "p-shop", "ArrowDown")).toBe("p-trail");
    expect(chosenAfter(overview, "pg-shop", "ArrowDown")).toBe("pg-trail");
    expect(chosenAfter(overview, "c-alpha-1", "ArrowDown")).toBe("p-shop");
    expect(chosenAfter(overview, "p-trail", "ArrowDown")).toBe("p-notes");
    expect(chosenAfter(overview, "p-notes", "ArrowUp")).toBe("p-trail");
    expect(chosenAfter(overview, "p-notes", "ArrowDown")).toBeNull();
    expect(chosenAfter(overview, "p-shop", "ArrowUp")).toBe("c-alpha-1");
  });
});

describe("the arrows on one project's canvas", () => {
  it("start on Now", () => {
    expect(firstChoice(shop)).toBe("now");
    expect(chosenAfter(shop, null, "ArrowDown")).toBe("now");
  });

  it("walk a stage down and up: each column top to bottom, then the next", () => {
    const walk = ["now", "g-runs", "t-t1", "g-main-journey-works", "t-t4"];
    for (let at = 0; at < walk.length - 1; at += 1) {
      expect(chosenAfter(shop, walk[at] ?? null, "ArrowDown")).toBe(walk[at + 1]);
      expect(chosenAfter(shop, walk[at + 1] ?? null, "ArrowUp")).toBe(walk[at]);
    }
    expect(chosenAfter(shop, "t-t4", "ArrowDown")).toBeNull();
  });

  it("step right and left through the stages along the wires nothing draws, and stop at the ends", () => {
    expect(stageAfter(shop, "t-t4", 1)?.id).toBe("alpha-2");
    expect(stageAfter(shop, "g-saved", 1)?.id).toBe("beta");
    expect(stageAfter(shop, "g-security", 1)).toBeNull();
    expect(stageAfter(shop, "g-saved", -1)?.id).toBe("alpha-1");
    expect(stageAfter(shop, "now", -1)).toBeNull();
    expect(chosenAfter(shop, "t-t4", "ArrowRight")).toBe("g-saved");
    expect(chosenAfter(shop, "goal", "ArrowLeft")).toBe("g-saved");
  });
});
