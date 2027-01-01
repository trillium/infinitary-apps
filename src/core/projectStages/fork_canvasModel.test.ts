import {
  fittedLine,
  fittedTitle,
  gatesToGo,
  overviewPlan,
  projectPlan,
} from "@shared/fork_projectCanvas/model";
import { describe, expect, it } from "vitest";
import {
  factsOf,
  projectFacts,
  resultOf,
  shopInput,
  taskOf,
  viewOf,
} from "../../../tests/helpers/fork_projectCanvasFacts";

// FORK-2075: the project canvas's boxes. Every project stands in the stage it
// works toward with a wire to its goal; one project's canvas holds a frame a
// stage with its gates, the tasks under them and finished work in stacks.

const notes = { id: "notes", name: "field-notes", key: "NOTE", track: "personal" };
const trail = {
  id: "trail",
  name: "trail-maps",
  key: "MAPS",
  track: "production",
  goal: { stage: "beta" as const, words: "" },
};
const loose = { id: "loose", name: "loose-ends", key: null, counts: null };

const boxOf = <B extends { id: string }>(boxes: B[], id: string) => {
  const box = boxes.find((each) => each.id === id);
  if (!box) throw new Error(`no box ${id}`);
  return box;
};

describe("every project's canvas", () => {
  const facts = factsOf([shopInput(), trail, notes, loose]);
  const plan = overviewPlan(facts, () => 80);

  it("heads a column for Not checked yet and each stage, left to right", () => {
    const heads = plan.boxes.filter((box) => box.kind === "stage");
    expect(heads.map((box) => box.title)).toEqual([
      "Not checked yet",
      "Alpha 1",
      "Alpha 2",
      "Beta",
      "Pre-release",
      "Release",
    ]);
    const xs = heads.map((box) => ("at" in box.place ? box.place.at[0] : Number.NaN));
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(new Set(xs).size).toBe(6);
  });

  it("stands a project in the stage it works toward, and one with no result under Not checked yet", () => {
    // Runs from a fresh copy passes and Main journey works fails: Alpha 1 is not passed yet.
    expect(boxOf(plan.boxes, "p-shop")).toMatchObject({ kind: "project", stage: "alpha-1" });
    expect(boxOf(plan.boxes, "p-trail")).toMatchObject({ stage: null, state: "idle" });
    const column = (id: string) => {
      const { place } = boxOf(plan.boxes, id);
      return "at" in place ? place.at[0] : Number.NaN;
    };
    expect(column("p-shop")).toBe(column("c-alpha-1"));
    expect(column("p-trail")).toBe(column("c-none"));
  });

  it("joins each project to its goal with a wire that says the gates to go", () => {
    const shop = factsOf([shopInput()]).projects[0];
    if (!shop) throw new Error("no project");
    const toGo = gatesToGo(shop.view);
    expect(toGo).toBe(shop.view.gates.length - 1);
    expect(plan.wires).toContainEqual({
      from: "p-shop",
      to: "pg-shop",
      label: `${toGo} gates to go`,
      drawn: true,
    });
    expect(boxOf(plan.boxes, "pg-shop")).toMatchObject({
      kind: "goal",
      stage: "release",
      project: "shop",
      title: "Goal: Release",
    });
    expect(boxOf(plan.boxes, "pg-shop").lines).toEqual([
      "Out and kept healthy",
      // One row a line: the words under the canvas say the goal whole.
      "Open to anyone in Los Ang…",
    ]);
  });

  it("draws no goal box or wire for a project with no goal, and says so", () => {
    expect(plan.boxes.some((box) => box.id === "pg-notes")).toBe(false);
    expect(plan.wires.some((wire) => wire.from === "p-notes")).toBe(false);
    expect(boxOf(plan.boxes, "p-notes").says[1]).toBe(
      "No goal set. Ask your first mate to set one.",
    );
  });

  it("says a reached goal on its wire once every gate up to it passes", () => {
    const passes = Object.fromEntries(
      viewOf(notes).gates.map((reading) => [reading.gate.id, [resultOf("passes")]]),
    );
    const done = overviewPlan(
      factsOf([{ ...notes, goal: { stage: "alpha-1", words: "" }, results: passes }]),
      () => 80,
    );
    expect(done.wires[0]?.label).toBe("goal reached");
    expect(boxOf(done.boxes, "p-notes")).toMatchObject({ stage: "alpha-1", state: "ok" });
  });

  it("frames each track's projects, and the ones on no track under Track not set", () => {
    expect(plan.frames.map((frame) => [frame.id, frame.title, frame.contains])).toEqual([
      ["track-production", "Production", ["p-shop", "pg-shop", "p-trail", "pg-trail"]],
      ["track-personal", "Personal tool", ["p-notes"]],
      ["track-none", "Track not set", ["p-loose"]],
    ]);
  });

  it("shows open work and what waits on the captain, or that no goal is set", () => {
    expect(boxOf(plan.boxes, "p-shop").lines).toEqual([
      "Alpha 1\u20031 of 3 pass",
      "5 open\u20031 on you",
    ]);
    expect(boxOf(plan.boxes, "p-notes").lines).toEqual([
      "not checked yet",
      "3 open\u2003no goal set",
    ]);
    expect(boxOf(plan.boxes, "p-loose").lines).toEqual(["not checked yet", "no goal set"]);
  });

  it("puts a goal in the project's own column under it, clear of the next row", () => {
    const same = factsOf([
      {
        ...trail,
        goal: { stage: "alpha-1", words: "" },
        results: { "runs-from-a-fresh-copy": [resultOf("fails")] },
      },
      notes,
    ]);
    const stacked = overviewPlan(same, () => 80);
    expect(boxOf(stacked.boxes, "pg-trail").place).toEqual({
      near: { of: "p-trail", side: "bottom", gap: 36 },
    });
    const rowOf = (id: string) => {
      const { place } = boxOf(stacked.boxes, id);
      return "at" in place ? place.at[1] : Number.NaN;
    };
    // The next track starts below the project, the gap and the goal.
    expect(rowOf("p-notes")).toBeGreaterThanOrEqual(rowOf("p-trail") + 80 + 36 + 80);
  });

  it("lists what Find matches inside each project: its gates and its tasks", () => {
    const inside = plan.inner.filter((inner) => inner.project === "shop");
    expect(inside.find((inner) => inner.box === "g-main-journey-works")?.text).toContain(
      "Chat answers 500.",
    );
    expect(inside.find((inner) => inner.box === "t-t4")).toEqual({
      project: "shop",
      box: "t-t4",
      text: "SHOP-4 Choose the checkout wording Waiting on you",
    });
    expect(inside.find((inner) => inner.box === "t-t1")?.stack).toBe("s-g-runs-from-a-fresh-copy");
  });
});

describe("one project's canvas", () => {
  const facts = factsOf([shopInput()]);
  const shop = facts.projects[0];
  if (!shop) throw new Error("no project");
  const stacked = { finished: "stacked" as const, open: [], recheck: { at: 5, running: false } };
  const plan = projectPlan(shop, facts, stacked);

  it("frames each stage of the track in order, titled with the stage and its line", () => {
    expect(plan.frames.map((frame) => frame.title)).toEqual([
      "Alpha 1\u2003Works for you",
      "Alpha 2\u2003Safe for a few testers",
      "Beta\u2003Open to real people",
      "Pre-release\u2003Ready to announce",
      "Release\u2003Out and kept healthy",
    ]);
    expect(plan.stages.map((stage) => [stage.id, stage.passing, stage.total, stage.now])).toEqual([
      ["alpha-1", 1, 3, true],
      ["alpha-2", 0, 3, false],
      ["beta", 0, 6, false],
      ["pre-release", 0, 4, false],
      ["release", 0, 2, false],
    ]);
  });

  it("ends a short track's canvas at its last stage", () => {
    const personal = factsOf([notes]);
    const only = personal.projects[0];
    if (!only) throw new Error("no project");
    expect(projectPlan(only, personal, stacked).frames.map((frame) => frame.id)).toEqual([
      "f-alpha-1",
    ]);
  });

  it("draws a gate with its result and date, whether it is shared or the project's own, and the commits since", () => {
    const measured = factsOf([shopInput({ since: { [resultOf("passes").commit]: 4 } })]);
    const drawn = projectPlan(measured.projects[0] ?? shop, measured, stacked);
    expect(boxOf(drawn.boxes, "g-main-journey-works")).toMatchObject({
      kind: "gate",
      stage: "alpha-1",
      title: "Main journey works",
      state: "danger",
      lines: ["fails\u2003Dec 21", "shared gate", "4 commits since"],
    });
    expect(boxOf(drawn.boxes, "g-card-data-stays-off-the-site").lines).toEqual([
      "partly\u2003Dec 13",
      "own gate",
      "4 commits since",
    ]);
    expect(boxOf(drawn.boxes, "g-checks-run-on-every-change")).toMatchObject({
      state: "idle",
      lines: ["not checked", "shared gate", "no result yet"],
    });
  });

  it("keeps a gate box's three lines whatever the measure says, so a recheck moves no box", () => {
    const lineOf = (since: number | null | undefined, running: boolean) => {
      const each = factsOf([
        shopInput(since === undefined ? {} : { since: { [resultOf("passes").commit]: since } }),
      ]);
      const drawn = projectPlan(each.projects[0] ?? shop, each, {
        ...stacked,
        recheck: { at: null, running },
      });
      return boxOf(drawn.boxes, "g-main-journey-works").lines;
    };
    expect(lineOf(undefined, true)[2]).toBe("counting commits…");
    expect(lineOf(undefined, false)[2]).toBe("commits since not counted");
    expect(lineOf(0, false)[2]).toBe("main has not moved");
    expect(lineOf(1, false)[2]).toBe("1 commit since");
    // The count already kept stays in sight while a new one is taken.
    expect(lineOf(7, true)[2]).toBe("7 commits since");
    for (const lines of [lineOf(undefined, true), lineOf(7, true), lineOf(0, false)])
      expect(lines).toHaveLength(3);
  });

  it("chains the open tasks under their gate, in key order", () => {
    expect(boxOf(plan.boxes, "t-t4")).toMatchObject({
      kind: "task",
      task: "t4",
      stage: "alpha-1",
      place: { near: { of: "g-main-journey-works", side: "bottom", gap: 12 } },
      lines: ["SHOP-4\u2003Waiting on you"],
    });
    expect(boxOf(plan.boxes, "t-t5").place).toEqual({
      near: { of: "t-t4", side: "bottom", gap: 12 },
    });
    expect(boxOf(plan.boxes, "t-t4").says[1]).toBe("Serves Main journey works (fails) in Alpha 1");
  });

  it("stands work aimed at a stage with no gate under Other work in that stage", () => {
    expect(boxOf(plan.boxes, "o-beta")).toMatchObject({ kind: "other", stage: "beta" });
    expect(boxOf(plan.boxes, "t-t6").place).toEqual({
      near: { of: "o-beta", side: "bottom", gap: 12 },
    });
    expect(plan.boxes.some((box) => box.id === "o-alpha-1")).toBe(false);
  });

  it("stacks finished work under its gate, and opens one stack or all of them in place", () => {
    const stack = {
      id: "s-g-runs-from-a-fresh-copy",
      title: "3 finished",
      contains: ["t-t1", "t-t2", "t-t3"],
    };
    expect(plan.stacks).toEqual([{ ...stack, collapsed: true }]);
    expect(boxOf(plan.boxes, "t-t2")).toMatchObject({ stack: stack.id, look: { dim: true } });
    // A collapsed stack widens its stage's frame by its top card alone.
    expect(plan.frames[0]?.contains).toContain("t-t1");
    expect(plan.frames[0]?.contains).not.toContain("t-t2");

    const opened = projectPlan(shop, facts, { ...stacked, open: [stack.id] });
    expect(opened.stacks).toEqual([{ ...stack, collapsed: false }]);
    expect(opened.frames[0]?.contains).toEqual(expect.arrayContaining(["t-t1", "t-t2", "t-t3"]));
    const shown = projectPlan(shop, facts, { ...stacked, finished: "shown" });
    expect(shown.stacks[0]?.collapsed).toBe(false);
    // Opening changes what is drawn, never where a card stands.
    expect(opened.boxes.map((box) => [box.id, box.place])).toEqual(
      plan.boxes.map((box) => [box.id, box.place]),
    );
  });

  it("joins Now and Goal with a dashed wire, and walks the stages with wires it does not draw", () => {
    expect(boxOf(plan.boxes, "now")).toMatchObject({
      kind: "now",
      lit: true,
      title: "Now: working toward Alpha 1",
      lines: ["1 of 3 Alpha 1 gates pass", "last checked Dec 21"],
    });
    expect(boxOf(plan.boxes, "goal")).toMatchObject({ kind: "goal", title: "Goal: Release" });
    expect(plan.wires.filter((wire) => wire.drawn)).toEqual([
      { from: "now", to: "goal", label: "17 gates to go", drawn: true },
    ]);
    expect(plan.wires.filter((wire) => !wire.drawn).map((wire) => [wire.from, wire.to])).toEqual([
      ["g-runs-from-a-fresh-copy", "g-saved-data-survives"],
      ["g-saved-data-survives", plan.stages[2]?.first],
      [plan.stages[2]?.first, plan.stages[3]?.first],
      [plan.stages[3]?.first, plan.stages[4]?.first],
    ]);
  });

  it("leaves dropped and unknown tasks out: a link to a task the facts lack draws nothing", () => {
    const fewer = projectFacts(
      shopInput({ tasks: [taskOf("t4", "SHOP-4", "Choose the wording")] }),
    );
    const drawn = projectPlan(fewer, facts, stacked);
    expect(drawn.boxes.filter((box) => box.kind === "task").map((box) => box.id)).toEqual(["t-t4"]);
    expect(drawn.stacks).toEqual([]);
  });
});

describe("words fitted to a box", () => {
  it("cuts a word no line holds, so the layout never cuts a title mid-word", () => {
    const fitted = fittedTitle(
      "infinitary-apps-fork-with-averyveryveryverylongunbrokenname",
      220,
      2,
    );
    expect(fitted.endsWith("…")).toBe(true);
    // 23 cells fit a 220-unit box's title row.
    for (const piece of fitted.split(/(?<=[_./:,-])|\s/))
      expect(piece.length).toBeLessThanOrEqual(23);
  });

  it("keeps a title that fits as it is, and a line to one row", () => {
    expect(fittedTitle("Main journey works", 220, 3)).toBe("Main journey works");
    expect(fittedLine("a".repeat(80), 220).length).toBe(26);
    expect(fittedLine("  two   words ", 220)).toBe("two words");
  });
});
