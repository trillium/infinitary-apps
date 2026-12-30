import type {
  CanvasFacts,
  CanvasProjectFacts,
  CanvasTask,
} from "../../src/shared/fork_projectCanvas/model";
import {
  DEFAULT_LADDER,
  DEFAULT_TRACKS,
  type Gate,
  type GateResult,
  type GateStatus,
  type Goal,
  gatesOf,
  latestResult,
  nextStage,
  type ProjectStagesView,
  stageOf,
  type TaskLink,
} from "../../src/shared/projectStages";

/**
 * The project canvas's facts for a test, built the way the service builds
 * them (`ProjectStagesService.view`): the stage and the next one are worked
 * out from the results, never written by hand.
 */

export const DAY_MS = 86_400_000;
/** Dec 21, 2026, noon UTC: a date every time zone a test runs in reads as Dec 21. */
export const CHECKED_AT = Date.UTC(2026, 11, 21, 12);
export const COMMIT = "1234567890abcdef1234567890abcdef12345678";

export function resultOf(status: GateStatus, more: Partial<GateResult> = {}): GateResult {
  return {
    status,
    evidence: "Walked it on the live site.",
    commit: COMMIT,
    at: CHECKED_AT,
    task: "SHOP-9",
    ...more,
  };
}

export type ProjectInput = {
  id: string;
  name: string;
  key?: string | null;
  track?: string;
  goal?: Goal;
  ownGates?: Gate[];
  results?: Record<string, GateResult[]>;
  links?: Record<string, TaskLink>;
  /** Commits since, by the commit a newest result names. */
  since?: Record<string, number | null>;
  tasks?: CanvasTask[];
  counts?: { open: number; onYou: number } | null;
};

export function viewOf(input: ProjectInput): ProjectStagesView {
  const track = DEFAULT_TRACKS.find((each) => each.id === input.track) ?? null;
  const saved = { gates: input.ownGates ?? [], results: input.results ?? {} };
  const gates = gatesOf(DEFAULT_LADDER, track ?? undefined, saved);
  const stage = stageOf(gates, saved);
  const readings = gates.map((gate) => {
    const latest = latestResult(saved, gate.id);
    return {
      gate,
      latest: latest ? { ...latest, commitsSince: input.since?.[latest.commit] ?? null } : null,
      history: saved.results[gate.id]?.length ?? 0,
    };
  });
  return {
    projectId: input.id,
    name: input.name,
    goal: input.goal ?? null,
    track,
    stage,
    next: nextStage(stage, track?.last ?? "release"),
    gates: readings,
    passing: readings.filter((reading) => reading.latest?.status === "passes").length,
    ownGates: saved.gates.map((gate) => gate.id),
    links: input.links ?? {},
  };
}

export function projectFacts(input: ProjectInput): CanvasProjectFacts {
  return {
    view: viewOf(input),
    key: input.key === undefined ? input.id.toUpperCase().slice(0, 4) : input.key,
    counts: input.counts === undefined ? { open: 3, onYou: 0 } : input.counts,
    tasks: input.tasks ?? [],
  };
}

export function factsOf(projects: ProjectInput[]): CanvasFacts {
  return { ladder: DEFAULT_LADDER, tracks: DEFAULT_TRACKS, projects: projects.map(projectFacts) };
}

export function taskOf(
  id: string,
  key: string,
  title: string,
  more: Partial<CanvasTask> = {},
): CanvasTask {
  return { id, key, title, finished: false, word: "Queued", onYou: false, ...more };
}

/** A storefront heading for Release: one Alpha 1 gate passes, with work under its gates and finished work to stack. */
export function shopInput(more: Partial<ProjectInput> = {}): ProjectInput {
  return {
    id: "shop",
    name: "storefront",
    key: "SHOP",
    track: "production",
    goal: { stage: "release", words: "Open to anyone in Los Angeles" },
    ownGates: [
      {
        id: "card-data-stays-off-the-site",
        name: "Card data stays off the site",
        how: "Payment goes through hosted checkout only.",
        stage: "beta",
      },
    ],
    results: {
      "runs-from-a-fresh-copy": [resultOf("passes")],
      "main-journey-works": [resultOf("fails", { evidence: "Chat answers 500." })],
      "card-data-stays-off-the-site": [resultOf("partly", { at: CHECKED_AT - 8 * DAY_MS })],
    },
    links: {
      t1: { gate: "runs-from-a-fresh-copy", setter: "firstmate" },
      t2: { gate: "runs-from-a-fresh-copy", setter: "decision" },
      t3: { gate: "runs-from-a-fresh-copy", setter: "decision" },
      t4: { gate: "main-journey-works", setter: "firstmate" },
      t5: { gate: "main-journey-works", setter: "firstmate" },
      t6: { aim: "beta", setter: "captain" },
    },
    tasks: [
      taskOf("t1", "SHOP-1", "Build from a clean clone", { finished: true, word: "Done" }),
      taskOf("t2", "SHOP-2", "Document the start steps", { finished: true, word: "Done" }),
      taskOf("t3", "SHOP-3", "Pin the toolchain", { finished: true, word: "Done" }),
      taskOf("t4", "SHOP-4", "Choose the checkout wording", {
        word: "Waiting on you",
        onYou: true,
      }),
      taskOf("t5", "SHOP-5", "Apply pending migrations to production"),
      taskOf("t6", "SHOP-6", "Sketch the referral page", { word: "Backlog" }),
    ],
    counts: { open: 5, onYou: 1 },
    ...more,
  };
}
