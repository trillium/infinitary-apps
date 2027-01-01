import { DiagramRefusedError, drawCardDiagrams } from "@shared/cardDiagram";
import { diagramOf, drawPlan, measuredHeights } from "@shared/fork_projectCanvas/canvas";
import {
  type CanvasPlan,
  overviewPlan,
  type ProjectPlanOptions,
  projectPlan,
} from "@shared/fork_projectCanvas/model";
import { canvasMovedByTasks, sameCanvas } from "@shared/fork_projectCanvas/read";
import { projectCanvasSchema, taskBoxId } from "@shared/fork_projectCanvas/schema";
import { DEFAULT_LADDER, type GateResult } from "@shared/projectStages";
import { describe, expect, it } from "vitest";
import {
  factsOf,
  type ProjectInput,
  resultOf,
  shopInput,
  taskOf,
} from "../../../tests/helpers/fork_projectCanvasFacts";

// FORK-2075: a planned canvas laid out by the fork's layout and drawn by the
// card diagram's drawer with no width cap; a drawing with a layout fault is
// refused, never drawn.

const stacked: ProjectPlanOptions = {
  finished: "stacked",
  open: [],
  recheck: { at: 5, running: false },
};

function shopPlan(options = stacked, input: Partial<ProjectInput> = {}): CanvasPlan {
  const facts = factsOf([shopInput(input)]);
  const shop = facts.projects[0];
  if (!shop) throw new Error("no project");
  return projectPlan(shop, facts, options);
}

function overview(inputs: ProjectInput[]): CanvasPlan {
  const facts = factsOf(inputs);
  return overviewPlan(facts, measuredHeights(overviewPlan(facts, null)));
}

const refusalsOf = (draw: () => unknown): string[] => {
  try {
    draw();
  } catch (error) {
    if (error instanceof DiagramRefusedError) return error.refusals;
    throw error;
  }
  return [];
};

describe("drawing a project's canvas", () => {
  const plan = shopPlan();
  const drawn = drawPlan(plan);

  it("draws far past a card figure's 750 units, in theme tokens, as one canvas", () => {
    expect(drawn.bounds.width).toBeGreaterThan(3000);
    expect(drawn.svg).toContain('data-inf-canvas=""');
    expect(drawn.svg).toContain("var(--bg-2)");
    expect(drawn.svg).not.toMatch(/#[0-9a-f]{6}/i);
    expect(drawn.svg).toContain(`viewBox="${drawn.bounds.x} ${drawn.bounds.y} `);
  });

  it("says where every drawn box is, with its kind, its stage and what it opens", () => {
    const box = (id: string) => drawn.boxes.find((each) => each.id === id);
    expect(box("g-main-journey-works")).toMatchObject({ kind: "gate", stage: "alpha-1" });
    expect(box("t-t4")).toMatchObject({ kind: "task", task: "t4" });
    expect(box("now")).toMatchObject({ kind: "now", x: 0, y: 0, width: 300 });
    for (const each of drawn.boxes) expect(drawn.svg).toContain(`data-box="${each.id}"`);
    expect(drawn.svg).toContain('data-kind="gate"');
    // A task stands under its gate, in the gate's column.
    expect(box("t-t4")?.x).toBe(box("g-main-journey-works")?.x);
    expect(box("t-t4")?.y).toBeGreaterThan(box("g-main-journey-works")?.y ?? 0);
  });

  it("frames each stage around its gates and tasks, left to right without overlap", () => {
    const stages = drawn.frames.filter(
      (frame) => frame.stage !== null && frame.id.startsWith("f-"),
    );
    expect(stages.map((frame) => frame.id)).toEqual([
      "f-alpha-1",
      "f-alpha-2",
      "f-beta",
      "f-pre-release",
      "f-release",
    ]);
    for (let at = 1; at < stages.length; at += 1) {
      const before = stages[at - 1];
      const here = stages[at];
      if (!before || !here) throw new Error("no frame");
      expect(here.x).toBeGreaterThan(before.x + before.width);
    }
  });

  it("draws a stack as its top card over a pile with its count, and leaves the cards behind it out", () => {
    expect(drawn.boxes.map((box) => box.id)).toContain("t-t1");
    expect(drawn.boxes.map((box) => box.id)).not.toContain("t-t2");
    expect(drawn.svg).toContain('data-stack="s-g-runs-from-a-fresh-copy" data-stacked=""');
    expect(drawn.svg).toContain("3 finished");
    expect(drawn.frames.find((frame) => frame.id === "s-g-runs-from-a-fresh-copy")).toMatchObject({
      stackedBoxCount: 3,
    });
  });

  it("opens a stack in place: its cards drawn where they stand, nothing else moved", () => {
    const opened = drawPlan(shopPlan({ ...stacked, open: ["s-g-runs-from-a-fresh-copy"] }));
    const placeOf = (from: typeof drawn, id: string) => {
      const box = from.boxes.find((each) => each.id === id);
      return box ? [box.x, box.y] : null;
    };
    expect(opened.boxes.map((box) => box.id)).toEqual(expect.arrayContaining(["t-t2", "t-t3"]));
    for (const box of drawn.boxes) expect(placeOf(opened, box.id)).toEqual(placeOf(drawn, box.id));
    expect(opened.frames.find((frame) => frame.id === "s-g-runs-from-a-fresh-copy")).toMatchObject({
      stackedBoxCount: null,
    });
    expect(opened.svg).not.toContain("data-stacked");
  });

  it("keeps every box where it was when only a recheck's words change", () => {
    const counted = drawPlan(
      shopPlan(
        { ...stacked, recheck: { at: 9, running: false } },
        {
          since: { [resultOf("passes").commit]: 12 },
        },
      ),
    );
    const running = drawPlan(shopPlan({ ...stacked, recheck: { at: null, running: true } }));
    const places = (from: typeof drawn) =>
      from.boxes.map((box) => [box.id, box.x, box.y, box.width, box.height]);
    expect(places(counted)).toEqual(places(drawn));
    expect(places(running)).toEqual(places(drawn));
    expect(counted.bounds).toEqual(drawn.bounds);
    expect(counted.svg).toContain("12 commits since");
  });

  it("answers a canvas the contract's schema takes", () => {
    const canvas = {
      at: 1,
      on: true,
      level: "project" as const,
      project: { id: "shop", name: "storefront" },
      refused: null,
      ...drawn,
      stages: plan.stages,
      inner: [],
      recheck: { at: 5, running: false },
      finished: "stacked" as const,
    };
    expect(projectCanvasSchema.safeParse(canvas).success).toBe(true);
  });
});

describe("drawing every project's canvas", () => {
  const trail = {
    id: "trail",
    name: "trail-maps",
    track: "production",
    goal: { stage: "beta" as const, words: "" },
  };
  const notes = { id: "notes", name: "field-notes", track: "personal" };

  it("draws each project in its column inside its track's frame, with its wire's words", () => {
    const drawn = drawPlan(overview([shopInput(), trail, notes]));
    const box = (id: string) => drawn.boxes.find((each) => each.id === id);
    expect(box("p-shop")?.x).toBe(box("c-alpha-1")?.x);
    expect(box("pg-shop")?.x).toBe(box("c-release")?.x);
    expect(box("p-shop")?.y).toBe(box("pg-shop")?.y);
    expect(drawn.svg).toContain("17 gates to go");
    expect(drawn.svg).toContain('stroke-dasharray="5 4"');
    const frame = drawn.frames.find((each) => each.id === "track-production");
    const shop = box("p-shop");
    if (!frame || !shop) throw new Error("not drawn");
    expect(frame.x).toBeLessThan(shop.x);
    expect(frame.y + frame.height).toBeGreaterThan(shop.y + shop.height);
    expect(drawn.wires).toContainEqual({ from: "p-shop", to: "pg-shop", drawn: true });
  });

  it("leaves room between two columns for the words of a wire to the very next one", () => {
    const next = {
      id: "next",
      name: "next-door",
      track: "production",
      goal: { stage: "alpha-1" as const, words: "" },
    };
    const drawn = drawPlan(overview([next]));
    expect(drawn.boxes.find((each) => each.id === "p-next")?.x).toBe(
      drawn.boxes.find((each) => each.id === "c-none")?.x,
    );
    expect(drawn.svg).toContain("3 gates to go");
  });

  it("draws without a fault whatever the names, goals and counts are", () => {
    const long = "infinitary-apps-fork-with-a-name-nobody-would-ever-type-on-purpose-twice";
    const many: ProjectInput[] = DEFAULT_LADDER.stages.flatMap((stage, at) => [
      {
        id: `same-${stage.id}`,
        name: `${long}-${at}`,
        track: "production",
        goal: { stage: "alpha-1" as const, words: "A goal in the column the project stands in" },
        results: { "runs-from-a-fresh-copy": [resultOf(at % 2 ? "fails" : "partly")] },
        counts: { open: 1234, onYou: 567 },
      },
      {
        id: `far-${stage.id}`,
        name: `p${at}`,
        track: at % 2 ? "production" : undefined,
        goal: { stage: stage.id, words: long },
        counts: null,
      },
    ]);
    expect(refusalsOf(() => drawPlan(overview(many)))).toEqual([]);
    expect(refusalsOf(() => drawPlan(overview([])))).toEqual([]);
  });
});

describe("a project's canvas at its limits", () => {
  it("draws without a fault with many gates, long titles and tall columns of tasks", () => {
    const passes: Record<string, GateResult[]> = Object.fromEntries(
      DEFAULT_LADDER.gates.map((gate, at) => [
        gate.id,
        [resultOf((["passes", "partly", "fails", "unchecked"] as const)[at % 4] ?? "fails")],
      ]),
    );
    const ownGates = Array.from({ length: 12 }, (_, at) => ({
      id: `own-gate-${at}`,
      name: `An own gate with a name as long as a gate name may be, ${at}`.slice(0, 60),
      how: "Checked by hand.",
      stage: DEFAULT_LADDER.stages[at % 5]?.id ?? "beta",
    }));
    const tasks = Array.from({ length: 60 }, (_, at) =>
      taskOf(
        `task-${at}`,
        `SHOP-${100 + at}`,
        `Averyveryveryverylongunbrokenwordinatitle and more words after it ${at}`,
        {
          finished: at % 3 === 0,
          word: at % 3 === 0 ? "Done" : "Waiting on you\u2003asked 3 days ago",
        },
      ),
    );
    const links = Object.fromEntries(
      tasks.map((task, at) => [
        task.id,
        at % 5 === 0
          ? { aim: DEFAULT_LADDER.stages[at % 4]?.id ?? "beta", setter: "captain" as const }
          : {
              gate: [...DEFAULT_LADDER.gates, ...ownGates][at % 29]?.id ?? "security-basics",
              setter: "decision" as const,
            },
      ]),
    );
    for (const finished of ["stacked", "shown"] as const) {
      const plan = shopPlan({ ...stacked, finished }, { results: passes, ownGates, tasks, links });
      expect(refusalsOf(() => drawPlan(plan))).toEqual([]);
    }
  });

  it("refuses a drawing with a fault, naming it, and draws nothing", () => {
    const plan = shopPlan();
    const over = plan.boxes.map((box) =>
      box.id === "goal" ? { ...box, place: { at: [40, 20] as [number, number] } } : box,
    );
    const refusals = refusalsOf(() => drawPlan({ ...plan, boxes: over }));
    expect(refusals.length).toBeGreaterThan(0);
    expect(refusals.join(" ")).toMatch(/overlap|covers|over/i);
  });
});

describe("the canvas on a card", () => {
  it("is a diagram block the card tool draws whole, past 750 units, while an ordinary diagram that wide is refused", () => {
    const { diagram } = diagramOf(shopPlan());
    expect(diagram.canvas).toBe(true);
    const figure = (data: unknown) =>
      `<figure aria-label="Project map: storefront"><script type="application/json" data-inf-diagram>${JSON.stringify(data)}</script></figure>`;
    const drawn = drawCardDiagrams(figure(diagram));
    expect(drawn.body).toContain("<svg");
    expect(drawn.body).toContain("Main journey works");
    expect(drawn.notes.join(" ")).not.toContain("keeps one drawing");
    const { canvas: _canvas, ...ordinary } = diagram;
    expect(refusalsOf(() => drawCardDiagrams(figure(ordinary))).join(" ")).toMatch(
      /past 750 its text would draw under 11 px/,
    );
  });
});

describe("keeping an open canvas current", () => {
  const drawn = drawPlan(shopPlan());
  const canvas = {
    at: 1,
    on: true,
    level: "project" as const,
    project: { id: "shop", name: "storefront" },
    refused: null,
    ...drawn,
    stages: [],
    inner: [{ project: "", box: taskBoxId("t2"), stack: "s-g-runs-from-a-fresh-copy", text: "" }],
    recheck: { at: 5, running: false },
    finished: "stacked" as const,
  };
  const delta = (ids: string[], removed: string[] = []) =>
    ({ upserts: ids.map((id) => ({ id })), removed }) as never;

  it("reads a project's canvas again only for a task it draws or hides in a stack", () => {
    expect(canvasMovedByTasks(delta(["t4"]), canvas)).toBe(true);
    expect(canvasMovedByTasks(delta(["t2"]), canvas)).toBe(true);
    expect(canvasMovedByTasks(delta([], ["t5"]), canvas)).toBe(true);
    expect(canvasMovedByTasks(delta(["elsewhere"]), canvas)).toBe(false);
  });

  it("reads every project's canvas again on any task change, and nothing while it is off or not yet read", () => {
    expect(canvasMovedByTasks(delta(["elsewhere"]), { ...canvas, level: "all" })).toBe(true);
    expect(canvasMovedByTasks(delta(["t4"]), { ...canvas, on: false })).toBe(false);
    expect(canvasMovedByTasks(delta(["t4"]), undefined)).toBe(false);
  });

  it("calls two answers the same canvas when only the home's clock moved", () => {
    expect(sameCanvas(canvas, { ...canvas, at: 99 })).toBe(true);
    expect(sameCanvas(canvas, { ...canvas, recheck: { at: 5, running: true } })).toBe(false);
    expect(sameCanvas(undefined, canvas)).toBe(false);
  });
});
