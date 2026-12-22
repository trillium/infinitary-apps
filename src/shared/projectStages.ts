import { z } from "zod";

/**
 * Release stages, gates, goals and gate results (docs/project-stages.md).
 * The ladder is written once for every project; a project keeps its own
 * goal, track, extra gates and gate results. The stage a project is in is
 * computed here from the recorded results, and nothing here judges a gate:
 * a crewmate checks one and records what it found.
 */

export const STAGE_IDS = ["alpha-1", "alpha-2", "beta", "pre-release", "release"] as const;
export const stageIdSchema = z.enum(STAGE_IDS);
export type StageId = z.infer<typeof stageIdSchema>;

/** The stage's rank on the ladder, lowest first. */
export const stageRank = (stage: StageId): number => STAGE_IDS.indexOf(stage);

export const stageSchema = z.strictObject({
  id: stageIdSchema,
  name: z.string().trim().min(1).max(40),
  line: z.string().trim().min(1).max(80),
});
export type Stage = z.infer<typeof stageSchema>;

const idSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(60);

export const gateSchema = z.strictObject({
  id: idSchema,
  name: z.string().trim().min(1).max(60),
  /** How the gate is checked: the words a crewmate follows. */
  how: z.string().trim().min(1).max(400),
  stage: stageIdSchema,
});
export type Gate = z.infer<typeof gateSchema>;

export const ladderSchema = z.strictObject({
  stages: z.array(stageSchema).length(STAGE_IDS.length),
  gates: z.array(gateSchema).max(200),
});
export type Ladder = z.infer<typeof ladderSchema>;

/**
 * A track is how far a kind of project climbs. Its own gate list, when it
 * has one, stands in for the shared gates on the stages it covers.
 */
export const trackSchema = z.strictObject({
  id: idSchema,
  name: z.string().trim().min(1).max(40),
  last: stageIdSchema,
  gates: z.array(gateSchema).max(60).optional(),
});
export type Track = z.infer<typeof trackSchema>;

export const GATE_STATUSES = ["passes", "partly", "fails", "unchecked"] as const;
export const gateStatusSchema = z.enum(GATE_STATUSES);
export type GateStatus = z.infer<typeof gateStatusSchema>;

export const EVIDENCE_CHARS = 300;

export const gateResultSchema = z.strictObject({
  status: gateStatusSchema,
  /** One line: what was seen, and where. */
  evidence: z.string().trim().min(1).max(EVIDENCE_CHARS),
  /** The commit the check ran on. */
  commit: z.string().regex(/^[0-9a-f]{7,40}$/),
  at: z.number().int().nonnegative(),
  /** The task key that checked it. */
  task: z.string().max(40).optional(),
});
export type GateResult = z.infer<typeof gateResultSchema>;

export const goalSchema = z.strictObject({
  stage: stageIdSchema,
  /** The captain's words for what the project should become. */
  words: z.string().trim().max(600),
});
export type Goal = z.infer<typeof goalSchema>;

/** Results kept per gate, newest last. */
export const RESULTS_KEPT = 25;

export const projectStagesSchema = z.strictObject({
  goal: goalSchema.optional(),
  track: idSchema.optional(),
  gates: z.array(gateSchema).max(60).default([]),
  results: z.record(idSchema, z.array(gateResultSchema).max(RESULTS_KEPT)).default({}),
});
export type ProjectStages = z.infer<typeof projectStagesSchema>;

/** A task's link: the one gate it serves, or the stage it aims at. */
export const LINK_SETTERS = ["captain", "firstmate", "decision"] as const;
export const taskLinkSchema = z.strictObject({
  gate: idSchema.optional(),
  aim: stageIdSchema.optional(),
  setter: z.enum(LINK_SETTERS),
});
export type TaskLink = z.infer<typeof taskLinkSchema>;

const g = (stage: StageId, id: string, name: string, how: string): Gate => ({
  id,
  name,
  how,
  stage,
});

/** The shared ladder every home starts with, until the captain asks for another. */
// i18n-exempt: the ladder is data the captain rewrites by asking the first mate, not a catalog message
export const DEFAULT_LADDER: Ladder = {
  stages: [
    { id: "alpha-1", name: "Alpha 1", line: "Works for you" },
    { id: "alpha-2", name: "Alpha 2", line: "Safe for a few testers" },
    { id: "beta", name: "Beta", line: "Open to real people" },
    { id: "pre-release", name: "Pre-release", line: "Ready to announce" },
    { id: "release", name: "Release", line: "Out and kept healthy" },
  ],
  gates: [
    g(
      "alpha-1",
      "runs-from-a-fresh-copy",
      "Runs from a fresh copy",
      "A clean copy builds and starts with the documented steps.",
    ),
    g(
      "alpha-1",
      "main-journey-works",
      "Main journey works",
      "Walk the main journey end to end where people use it.",
    ),
    g(
      "alpha-1",
      "checks-run-on-every-change",
      "Checks run on every change",
      "Checks run on each change and pass on the main line.",
    ),
    g(
      "alpha-2",
      "saved-data-survives",
      "Saved data survives",
      "A backup restores every row; an update keeps saved data (P0-1).",
    ),
    g(
      "alpha-2",
      "you-hear-about-trouble",
      "You hear about trouble",
      "Downtime and errors reach you within 5 minutes, with the reason (P0-2, P0-3).",
    ),
    g(
      "alpha-2",
      "private-data-stays-private",
      "Private data stays private",
      "No secret in code; visitors and other members read nothing private.",
    ),
    g(
      "beta",
      "security-basics",
      "Security basics",
      "OWASP ASVS level 1 over sign-in, forms and uploads (P0-4).",
    ),
    g(
      "beta",
      "usable-by-everyone",
      "Usable by everyone",
      "Keyboard and screen reader through the journey; contrast (P0-6).",
    ),
    g(
      "beta",
      "fast-on-phones",
      "Fast on phones",
      "Phone LCP 2.5 s or less on the main pages (P0-7).",
    ),
    g(
      "beta",
      "each-step-is-counted",
      "Each step is counted",
      "Every journey step is counted with its channel (P0-9).",
    ),
    g(
      "beta",
      "people-can-reach-you",
      "People can reach you",
      "A way to reach you one tap away on every page (P0-10).",
    ),
    g(
      "pre-release",
      "no-open-blocker-bugs",
      "No open blocker bugs",
      "No known data loss, leak or broken journey.",
    ),
    g(
      "pre-release",
      "a-real-person-walked-it",
      "A real person walked it",
      "Someone finishes the journey on a real phone (P1-9).",
    ),
    g(
      "pre-release",
      "versioned-with-a-way-back",
      "Versioned, with a way back",
      "Each release has a version, notes and a tested way back.",
    ),
    g(
      "pre-release",
      "easy-to-find-and-understand",
      "Easy to find and understand",
      "Offer above the fold; sitemap and search basics (P0-8, P0-11).",
    ),
    g(
      "release",
      "published-from-a-tagged-version",
      "Published from a tagged version",
      "The release comes from a tag, with its notes.",
    ),
    g(
      "release",
      "every-gate-passes-at-that-version",
      "Every gate passes at that version",
      "Each gate is re-checked at the released version.",
    ),
  ],
};

/** A personal tool's own short gate list, offered as a start: Alpha 1's three gates. */
const personalGates = (): Gate[] =>
  DEFAULT_LADDER.gates
    .filter((gate) => gate.stage === "alpha-1")
    .map((gate) => ({ ...gate, id: `personal-${gate.id}` }));

/** The tracks every home starts with; the captain adds, rewrites or removes them by asking. */
// i18n-exempt: tracks are data the captain defines by asking the first mate, not catalog messages
export const DEFAULT_TRACKS: Track[] = [
  { id: "production", name: "Production", last: "release" },
  { id: "personal", name: "Personal tool", last: "alpha-1", gates: personalGates() },
];

/** What a project's ladder holds: every gate it must pass, by stage. */
export function gatesOf(
  ladder: Ladder,
  track: Track | undefined,
  project: Pick<ProjectStages, "gates">,
): Gate[] {
  const last = track ? stageRank(track.last) : STAGE_IDS.length - 1;
  const base = track?.gates ?? ladder.gates;
  return [...base, ...project.gates]
    .filter((gate) => stageRank(gate.stage) <= last)
    .sort((a, b) => stageRank(a.stage) - stageRank(b.stage));
}

/** A gate's latest result, if it has any. */
export function latestResult(
  project: Pick<ProjectStages, "results">,
  gateId: string,
): GateResult | undefined {
  return project.results[gateId]?.at(-1);
}

/**
 * The highest stage whose gates, and every earlier stage's, all pass: a
 * typed fact worked out from the results, never a judgment. A stage between
 * two that have gates, and holds none itself, passes with nothing to check;
 * no stage past the last one that has a gate is reached, so a short track
 * ends where its gates end. A project with no gate is in no stage; `null`
 * also means the first stage is not yet passed.
 */
export function stageOf(
  gates: readonly Gate[],
  project: Pick<ProjectStages, "results">,
): StageId | null {
  const top = Math.max(-1, ...gates.map((gate) => stageRank(gate.stage)));
  let reached: StageId | null = null;
  for (const stage of STAGE_IDS.slice(0, top + 1)) {
    const here = gates.filter((gate) => gate.stage === stage);
    if (!here.every((gate) => latestResult(project, gate.id)?.status === "passes")) break;
    reached = stage;
  }
  return reached;
}

/** The stage a project works toward: the one after the one it is in, never past its last. */
export function nextStage(reached: StageId | null, last: StageId): StageId | null {
  const next = STAGE_IDS[reached === null ? 0 : stageRank(reached) + 1];
  return next && stageRank(next) <= stageRank(last) ? next : null;
}

/** A change the service refuses in words; the first mate, a crewmate and the handlers hand its message back. */
export class ProjectStagesRefusal extends Error {}

/**
 * One change the captain asks of the first mate: the ladder, a goal, a track,
 * a project's own gate or a task's link. A gate result is not among them: only
 * the crew task that ran the check records one (`projectResultChangeSchema`).
 */
export const projectStagesChangeSchema = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("stage"),
    stage: stageIdSchema,
    name: stageSchema.shape.name.optional(),
    line: stageSchema.shape.line.optional(),
  }),
  z.strictObject({ op: z.literal("gate"), gate: gateSchema }),
  z.strictObject({ op: z.literal("remove-gate"), gateId: idSchema }),
  z.strictObject({ op: z.literal("track"), track: trackSchema }),
  z.strictObject({ op: z.literal("remove-track"), trackId: idSchema }),
  z.strictObject({
    op: z.literal("goal"),
    projectId: z.string().min(1),
    stage: stageIdSchema,
    words: goalSchema.shape.words,
  }),
  z.strictObject({ op: z.literal("clear-goal"), projectId: z.string().min(1) }),
  z.strictObject({
    op: z.literal("project-track"),
    projectId: z.string().min(1),
    trackId: idSchema.nullable(),
  }),
  z.strictObject({
    op: z.literal("project-gate"),
    projectId: z.string().min(1),
    gate: gateSchema,
  }),
  z.strictObject({
    op: z.literal("remove-project-gate"),
    projectId: z.string().min(1),
    gateId: idSchema,
  }),
  z.strictObject({
    op: z.literal("link"),
    taskId: z.string().min(1),
    gate: idSchema.optional(),
    aim: stageIdSchema.optional(),
  }),
  z.strictObject({ op: z.literal("unlink"), taskId: z.string().min(1) }),
]);
export type ProjectStagesChange = z.infer<typeof projectStagesChangeSchema>;

/** A gate result, recorded by the crew task that ran the check. */
export const projectResultChangeSchema = z.strictObject({
  op: z.literal("result"),
  projectId: z.string().min(1),
  gateId: idSchema,
  status: gateStatusSchema,
  evidence: gateResultSchema.shape.evidence,
  commit: gateResultSchema.shape.commit,
  task: z.string().max(40).optional(),
});
export type ProjectResultChange = z.infer<typeof projectResultChangeSchema>;

export const projectStagesChangeResultSchema = z.object({
  done: z.record(z.string(), z.unknown()),
});
export type ProjectStagesChangeResult = z.infer<typeof projectStagesChangeResultSchema>;

export const projectMapSettingSchema = z.strictObject({ on: z.boolean() });
export type ProjectMapSetting = z.infer<typeof projectMapSettingSchema>;

export const gateReadingSchema = z.strictObject({
  gate: gateSchema,
  latest: gateResultSchema
    .extend({ commitsSince: z.number().int().nonnegative().nullable() })
    .nullable(),
  history: z.number().int().nonnegative(),
});

export const projectStagesViewSchema = z.strictObject({
  projectId: z.string(),
  name: z.string(),
  goal: goalSchema.nullable(),
  track: trackSchema.nullable(),
  stage: stageIdSchema.nullable(),
  next: stageIdSchema.nullable(),
  gates: z.array(gateReadingSchema),
  passing: z.number().int().nonnegative(),
  /** The gates this project added to its track's, by id. */
  ownGates: z.array(idSchema),
  /** Each task's link by task id, as the first mate or the decision model set it. */
  links: z.record(z.string(), taskLinkSchema),
});

export const projectStagesReadSchema = z.strictObject({
  on: z.boolean(),
  ladder: ladderSchema,
  tracks: z.array(trackSchema),
  projects: z.array(projectStagesViewSchema),
});

export type GateReading = z.infer<typeof gateReadingSchema>;
export type ProjectStagesView = z.infer<typeof projectStagesViewSchema>;
export type ProjectStagesRead = z.infer<typeof projectStagesReadSchema>;
