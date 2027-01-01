import type { CanvasLook } from "../cardDiagram";
import { FACT_GAP } from "../factGap";
import { cellsOfText } from "../glimmervoidLayout/index";
import { formatDate, formatNumber } from "../i18n/format";
import * as m from "../i18n/messages.generated";
import {
  type GateReading,
  type GateStatus,
  type Ladder,
  type ProjectStagesView,
  STAGE_IDS,
  type Stage,
  type StageId,
  stageRank,
  type Track,
} from "../projectStages";
import {
  type CanvasBox,
  type CanvasInner,
  type CanvasRecheck,
  type CanvasStage,
  taskBoxId,
} from "./schema";

/**
 * The project canvas's boxes (docs/project-stages.md, "The canvas"): what
 * each level holds and where, as plain data the layout places and the drawer
 * draws. Nothing here measures or routes; every word a box shows is fitted
 * to its width first, so real names never make a drawing the layout refuses.
 */

/** A task the canvas draws: one a project links to a gate or a stage. */
export type CanvasTask = {
  id: string;
  key: string;
  title: string;
  /** Done: finished work, which stacks. */
  finished: boolean;
  /** Its status in the board's words. */
  word: string;
  /** A decision of its waits on the captain. */
  onYou: boolean;
};

export type CanvasProjectFacts = {
  view: ProjectStagesView;
  /** The project's key, as a task key leads with it; none for a project that has none. */
  key: string | null;
  /** Null where the board keeps no count for the project. */
  counts: { open: number; onYou: number } | null;
  tasks: CanvasTask[];
};

export type CanvasFacts = {
  ladder: Ladder;
  tracks: Track[];
  projects: CanvasProjectFacts[];
};

type Place = { at: [number, number] } | { near: { of: string; side: "bottom"; gap: number } };

export type PlannedBox = Omit<CanvasBox, "x" | "y" | "width" | "height"> & {
  title: string;
  lines: string[];
  place: Place;
  width: number;
  lit?: boolean;
  state?: "ok" | "warn" | "danger" | "idle";
  look: CanvasLook;
};

export type PlannedFrame = { id: string; title: string; contains: string[]; stage: StageId | null };

/** Finished work under one gate or stage: a stack while collapsed, its cards in place while open. */
export type PlannedStack = { id: string; title: string; contains: string[]; collapsed: boolean };

export type PlannedWire = {
  from: string;
  to: string;
  label?: string;
  /** A wire the keys walk and the drawing leaves out: a stage to the next. */
  drawn: boolean;
};

export type CanvasPlan = {
  label: string;
  boxes: PlannedBox[];
  frames: PlannedFrame[];
  stacks: PlannedStack[];
  wires: PlannedWire[];
  stages: CanvasStage[];
  inner: CanvasInner[];
};

const TITLE_CELL_PX = 8.4;
const LINE_CELL_PX = 7.5;
const BOX_PADDING = 12;
const SOFT_BREAK = /(?<=[_./:,-])/;
const ELLIPSIS = "…";

const titleCells = (width: number) => Math.floor((width - BOX_PADDING * 2) / TITLE_CELL_PX);
const lineCells = (width: number) => Math.floor((width - BOX_PADDING * 2) / LINE_CELL_PX);

/** Cuts text to a number of mono cells, ending in an ellipsis when it was longer. */
function cut(text: string, cells: number): string {
  if (cellsOfText(text) <= cells) return text;
  let kept = "";
  for (const char of text) {
    if (cellsOfText(kept + char) > cells - 1) break;
    kept += char;
  }
  return `${kept.trimEnd()}${ELLIPSIS}`;
}

/**
 * A title the layout can wrap whole: a word no line holds, even split where
 * the layout may break it, is cut short, since a title cut mid-word is a
 * fault that refuses the drawing; and the whole is kept to `rows` rows.
 */
export function fittedTitle(text: string, width: number, rows: number): string {
  const cells = titleCells(width);
  const words = text
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .map((word) =>
      word.split(SOFT_BREAK).some((piece) => cellsOfText(piece) > cells) ? cut(word, cells) : word,
    );
  const fitted = words.join(" ");
  // A wrapped row seldom fills, so the whole title is kept a little under the rows' cells.
  return cut(fitted || ELLIPSIS, Math.max(cells, rows * cells - Math.ceil(cells / 3)));
}

/** A body line kept to one row, so a box's height never moves with its words. */
export function fittedLine(text: string, width: number): string {
  const kept = text.replace(/\s+/g, (run) => (run.includes(FACT_GAP) ? FACT_GAP : " "));
  return cut(kept.trim() || ELLIPSIS, lineCells(width));
}

/** A frame's title is drawn at 11 px in a mono face, 0.6 em a cell, 12 units in from each edge. */
function fittedFrameTitle(text: string, frameWidth: number): string {
  return cut(text, Math.floor((frameWidth - 24) / 6.6) - 1);
}

const safeId = (text: string) => text.replace(/[^A-Za-z0-9_-]/g, "_");

const STATE_OF: Record<GateStatus, "ok" | "warn" | "danger" | "idle"> = {
  passes: "ok",
  partly: "warn",
  fails: "danger",
  unchecked: "idle",
};

export function gateStatusWord(status: GateStatus | null): string {
  switch (status) {
    case "passes":
      return m.projectMapGatePasses();
    case "partly":
      return m.projectMapGatePartly();
    case "fails":
      return m.projectMapGateFails();
    default:
      return m.projectMapGateUnchecked();
  }
}

const day = (at: number) => formatDate(at, { month: "short", day: "numeric" });

function stageOf(ladder: Ladder, id: StageId): Stage {
  return ladder.stages.find((stage) => stage.id === id) ?? { id, name: id, line: id };
}

/** The gates between a project and its goal that do not pass yet. */
export function gatesToGo(view: ProjectStagesView): number {
  if (!view.goal) return 0;
  const goal = stageRank(view.goal.stage);
  return view.gates.filter(
    (reading) => stageRank(reading.gate.stage) <= goal && reading.latest?.status !== "passes",
  ).length;
}

function goalSays(toGo: number, goalStage: string | null): string {
  if (goalStage === null) return m.projectMapSaysProjectNoGoal();
  return toGo === 0
    ? m.projectMapSaysProjectReached({ stage: goalStage })
    : m.projectMapSaysProjectGoal({ count: toGo, stage: goalStage });
}

const checked = (view: ProjectStagesView) => view.gates.some((reading) => reading.latest !== null);

/** The newest date any gate of the project was checked, or null. */
function lastChecked(view: ProjectStagesView): number | null {
  const times = view.gates.flatMap((reading) => (reading.latest ? [reading.latest.at] : []));
  return times.length > 0 ? Math.max(...times) : null;
}

/** The stage a project stands in on the all-projects canvas: the one it works toward, or its last. */
function columnOf(view: ProjectStagesView): StageId | null {
  if (!checked(view)) return null;
  return view.next ?? view.stage;
}

function passingLine(view: ProjectStagesView, ladder: Ladder): string {
  const stage = columnOf(view);
  if (stage === null) return m.projectMapNotCheckedYet();
  const here = view.gates.filter((reading) => reading.gate.stage === stage);
  return m.projectMapStagePassing({
    stage: stageOf(ladder, stage).name,
    passing: formatNumber(here.filter((reading) => reading.latest?.status === "passes").length),
    total: formatNumber(here.length),
  });
}

function countsLine(project: CanvasProjectFacts): string {
  const goal = project.view.goal ? "" : `${FACT_GAP}${m.projectMapNoGoal()}`;
  if (!project.counts) return m.projectMapNoGoal();
  const { open, onYou } = project.counts;
  return onYou > 0
    ? m.projectMapOpenOnYou({ open: formatNumber(open), waiting: formatNumber(onYou) })
    : `${m.projectMapOpen({ open: formatNumber(open) })}${goal}`;
}

const OVERVIEW_BOX = 220;
/**
 * A column's pitch: its box, and between two columns the room a wire's words
 * need when a goal stands in the very next one. The layout sets a label only
 * where it clears both boxes, at 7.5 units a cell, and "999 gates to go" is 15.
 */
const OVERVIEW_COLUMN = 340;
const OVERVIEW_HEADER_Y = -150;
/** Room between a project's box and its goal's when both stand in one column. */
const SAME_COLUMN_GAP = 36;
const ROW_GAP = 16;
/** A frame draws 18 units around its boxes and a 26-unit title strip above them. */
const FRAME_PADDING = 18;
const FRAME_TITLE = 26;
const TRACK_GAP = 20;

type Measure = (id: string) => number;

/**
 * Every project's canvas: a column for each stage after Not checked yet, each
 * project in the stage it works toward inside its track's frame, with a wire
 * to its goal. `heightOf` is each box's laid-out height, which sets the rows;
 * the first pass, with none measured yet, only sizes the boxes.
 */
export function overviewPlan(facts: CanvasFacts, heightOf: Measure | null): CanvasPlan {
  const { ladder } = facts;
  const columnX = (stage: StageId | null) =>
    stage === null ? 0 : (stageRank(stage) + 1) * OVERVIEW_COLUMN;
  const boxes: PlannedBox[] = [];
  const frames: PlannedFrame[] = [];
  const wires: PlannedWire[] = [];
  const inner: CanvasInner[] = [];
  const header = (id: string, stage: StageId | null, title: string, line: string): PlannedBox => ({
    id,
    kind: "stage",
    stage,
    title: fittedTitle(title, OVERVIEW_BOX, 2),
    lines: [fittedLine(line, OVERVIEW_BOX)],
    place: { at: [columnX(stage), OVERVIEW_HEADER_Y] },
    width: OVERVIEW_BOX,
    text: `${title} ${line}`,
    says: [m.projectMapSaysColumn({ stage: title, line })],
    look: { kind: "stage", dashed: true },
  });
  boxes.push(header("c-none", null, m.projectMapNotChecked(), m.projectMapNoResults()));
  for (const stage of ladder.stages)
    boxes.push(header(`c-${stage.id}`, stage.id, stage.name, stage.line));

  const groups = new Map<string, { title: string; projects: CanvasProjectFacts[] }>();
  for (const track of facts.tracks) groups.set(track.id, { title: track.name, projects: [] });
  const none = { title: m.projectMapTrackNotSet(), projects: [] as CanvasProjectFacts[] };
  for (const project of [...facts.projects].sort((a, b) =>
    a.view.name.localeCompare(b.view.name),
  )) {
    const group = project.view.track ? groups.get(project.view.track.id) : undefined;
    (group ?? none).projects.push(project);
  }

  let y = 0;
  const groupsDrawn = [...groups.entries(), ["none", none] as const].filter(
    ([, group]) => group.projects.length > 0,
  );
  for (const [trackId, group] of groupsDrawn) {
    const contains: string[] = [];
    let right = 0;
    for (const project of group.projects) {
      const { view } = project;
      const id = `p-${safeId(view.projectId)}`;
      const stage = columnOf(view);
      const toGo = gatesToGo(view);
      const goalStage = view.goal ? stageOf(ladder, view.goal.stage) : null;
      const track = view.track?.name ?? m.projectMapTrackNotSet();
      const lines = [passingLine(view, ladder), countsLine(project)];
      boxes.push({
        id,
        kind: "project",
        stage,
        project: view.projectId,
        title: fittedTitle(view.name, OVERVIEW_BOX, 2),
        lines: lines.map((line) => fittedLine(line, OVERVIEW_BOX)),
        place: { at: [columnX(stage), y] },
        width: OVERVIEW_BOX,
        state: stage === null ? "idle" : toGo === 0 && view.goal ? "ok" : "warn",
        text: [view.name, project.key ?? "", track, ...lines].join(" "),
        says: [
          [view.name, track, ...lines].join(FACT_GAP),
          goalSays(toGo, goalStage?.name ?? null),
        ],
        look: { kind: "project" },
      });
      contains.push(id);
      right = Math.max(right, columnX(stage) + OVERVIEW_BOX);
      let rowHeight = heightOf?.(id) ?? 0;
      if (view.goal && goalStage) {
        const goalId = `pg-${safeId(view.projectId)}`;
        const below = view.goal.stage === stage;
        const words = view.goal.words.trim();
        boxes.push({
          id: goalId,
          kind: "goal",
          stage: view.goal.stage,
          project: view.projectId,
          title: fittedTitle(m.projectMapGoal({ stage: goalStage.name }), OVERVIEW_BOX, 2),
          lines: [goalStage.line, ...(words ? [words] : [])].map((line) =>
            fittedLine(line, OVERVIEW_BOX),
          ),
          place: below
            ? { near: { of: id, side: "bottom", gap: SAME_COLUMN_GAP } }
            : { at: [columnX(view.goal.stage), y] },
          width: OVERVIEW_BOX,
          text: [m.projectMapGoal({ stage: goalStage.name }), goalStage.line, words].join(" "),
          says: [
            m.projectMapSaysGoal({
              stage: goalStage.name,
              project: view.name,
              line: goalStage.line,
            }),
            words || m.projectMapSaysGoalNoWords(),
          ],
          look: { kind: "goal", dashed: true },
        });
        contains.push(goalId);
        wires.push({
          from: id,
          to: goalId,
          label: toGo === 0 ? m.projectMapGoalReached() : m.projectMapGatesToGo({ count: toGo }),
          drawn: true,
        });
        right = Math.max(right, columnX(view.goal.stage) + OVERVIEW_BOX);
        const goalHeight = heightOf?.(goalId) ?? 0;
        rowHeight = below
          ? rowHeight + SAME_COLUMN_GAP + goalHeight
          : Math.max(rowHeight, goalHeight);
      }
      inner.push(...innerOf(project, facts));
      y += rowHeight + ROW_GAP;
    }
    frames.push({
      id: `track-${safeId(trackId)}`,
      title: fittedFrameTitle(group.title, right + FRAME_PADDING * 2),
      contains,
      stage: null,
    });
    y += FRAME_PADDING * 2 + FRAME_TITLE + TRACK_GAP - ROW_GAP;
  }
  return {
    label: m.projectMapAllLabel(),
    boxes,
    frames,
    stacks: [],
    wires,
    stages: [],
    inner,
  };
}

const PROJECT_BOX = 220;
/** A column's pitch: its box, and room for the frames' edges between two stages' columns. */
const PROJECT_COLUMN = 250;
const STAGE_GAP = 110;
/** Where the gates' row starts: under Now, its wire to Goal and each stage frame's title strip, close enough that Now and the first gates read in one small view. */
const GATE_Y = 160;
const TASK_GAP = 12;
/** Room above a group of finished work for its title. */
const STACK_GAP = TASK_GAP + FRAME_TITLE;
const NOW_BOX = 300;

export type ProjectPlanOptions = {
  finished: "stacked" | "shown";
  open: readonly string[];
  recheck: CanvasRecheck;
};

function sinceLine(reading: GateReading, recheck: CanvasRecheck): string {
  if (!reading.latest) return m.projectMapGateNoResult();
  const since = reading.latest.commitsSince;
  // A count already kept stays in sight while a new one is taken: only its mark changes, never the box.
  if (since === null)
    return recheck.running ? m.projectMapGateRechecking() : m.projectMapGateNotMeasured();
  return since === 0 ? m.projectMapGateAtTip() : m.projectMapGateCommitsSince({ count: since });
}

const byKey = (a: CanvasTask, b: CanvasTask) =>
  a.key.localeCompare(b.key, undefined, { numeric: true });

function taskBox(
  task: CanvasTask,
  stage: StageId,
  place: Place,
  serves: string,
  stack: string | undefined,
): PlannedBox {
  const line = `${task.key}${FACT_GAP}${task.word}`;
  return {
    id: taskBoxId(task.id),
    kind: "task",
    stage,
    task: task.id,
    ...(stack ? { stack } : {}),
    title: fittedTitle(task.title, PROJECT_BOX, 4),
    lines: [fittedLine(line, PROJECT_BOX)],
    place,
    width: PROJECT_BOX,
    text: `${task.key} ${task.title} ${task.word}`,
    says: [`${task.key}${FACT_GAP}${task.title}${FACT_GAP}${task.word}`, serves],
    look: { kind: "task", ...(task.finished ? { dim: true } : {}) },
  };
}

type Column = { head: PlannedBox; tasks: CanvasTask[]; serves: string };

/** The columns of one project's stages, in order: a gate each, then the stage's other work. */
function columnsOf(
  project: CanvasProjectFacts,
  facts: CanvasFacts,
  recheck: CanvasRecheck,
): { stage: Stage; columns: Column[] }[] {
  const { view } = project;
  const last = stageRank(view.track?.last ?? "release");
  const tasksById = new Map(project.tasks.map((task) => [task.id, task]));
  const linked = (test: (link: ProjectStagesView["links"][string]) => boolean) =>
    Object.entries(view.links)
      .filter(([, link]) => test(link))
      .flatMap(([taskId]) => tasksById.get(taskId) ?? [])
      .sort(byKey);
  const gateIds = new Set(view.gates.map((reading) => reading.gate.id));
  return STAGE_IDS.slice(0, last + 1).map((stageId) => {
    const stage = stageOf(facts.ladder, stageId);
    const columns: Column[] = view.gates
      .filter((reading) => reading.gate.stage === stageId)
      .map((reading) => {
        const { gate, latest } = reading;
        const own = view.ownGates.includes(gate.id);
        const status = gateStatusWord(latest?.status ?? null);
        const lines = [
          latest ? m.projectMapGateResult({ status, date: day(latest.at) }) : status,
          own ? m.projectMapGateOwn() : m.projectMapGateShared(),
          sinceLine(reading, recheck),
        ];
        return {
          head: {
            id: `g-${safeId(gate.id)}`,
            kind: "gate" as const,
            stage: stageId,
            title: fittedTitle(gate.name, PROJECT_BOX, 3),
            lines: lines.map((line) => fittedLine(line, PROJECT_BOX)),
            place: { at: [0, GATE_Y] as [number, number] },
            width: PROJECT_BOX,
            state: STATE_OF[latest?.status ?? "unchecked"],
            text: [gate.name, gate.how, status, latest?.evidence ?? "", lines[1]].join(" "),
            says: [
              [gate.name, stage.name, lines[1], lines[0], lines[2]].join(FACT_GAP),
              latest
                ? m.projectMapSaysGateResult({
                    evidence: latest.evidence,
                    commit: latest.commit.slice(0, 9),
                    task: latest.task ?? m.projectMapSaysNoTask(),
                  })
                : m.projectMapSaysGateNoResult(),
              m.projectMapSaysGateHow({ how: gate.how }),
            ],
            look: { kind: "gate" },
          },
          tasks: linked((link) => link.gate === gate.id),
          serves: m.projectMapSaysServes({ gate: gate.name, status, stage: stage.name }),
        };
      });
    // A task whose gate the project no longer has still aims at nothing here; only an aim places it.
    const aimed = linked(
      (link) => link.aim === stageId && (link.gate === undefined || !gateIds.has(link.gate)),
    );
    if (aimed.length > 0 || columns.length === 0) {
      const empty = columns.length === 0 && aimed.length === 0;
      const title = empty ? m.projectMapStageNoGates() : m.projectMapOtherWork();
      const line = empty ? m.projectMapStageNothingToCheck() : m.projectMapOtherWorkLine();
      columns.push({
        head: {
          id: `o-${stageId}`,
          kind: "other",
          stage: stageId,
          title: fittedTitle(title, PROJECT_BOX, 2),
          lines: [fittedLine(line, PROJECT_BOX)],
          place: { at: [0, GATE_Y] },
          width: PROJECT_BOX,
          text: `${title} ${line}`,
          says: [m.projectMapSaysOther({ title, stage: stage.name, line })],
          look: { kind: "other", dashed: true },
        },
        tasks: aimed,
        serves: m.projectMapSaysAims({ stage: stage.name }),
      });
    }
    return { stage, columns };
  });
}

/** What Find matches inside a project while every project shows: its gates, its tasks, its other work. */
function innerOf(project: CanvasProjectFacts, facts: CanvasFacts): CanvasInner[] {
  const found: CanvasInner[] = [];
  for (const { columns } of columnsOf(project, facts, { at: null, running: false }))
    for (const column of columns) {
      found.push({ project: project.view.projectId, box: column.head.id, text: column.head.text });
      const stack = `s-${column.head.id}`;
      for (const task of column.tasks)
        found.push({
          project: project.view.projectId,
          box: taskBoxId(task.id),
          ...(task.finished ? { stack } : {}),
          text: `${task.key} ${task.title} ${task.word}`,
        });
    }
  return found;
}

/**
 * One project's canvas: a frame for each stage of its track, each gate with
 * the tasks under it, the stage's other work, finished work stacked or in
 * place, and Now and Goal joined by a wire.
 */
export function projectPlan(
  project: CanvasProjectFacts,
  facts: CanvasFacts,
  options: ProjectPlanOptions,
): CanvasPlan {
  const { view } = project;
  const boxes: PlannedBox[] = [];
  const frames: PlannedFrame[] = [];
  const stacks: PlannedStack[] = [];
  const wires: PlannedWire[] = [];
  const stages: CanvasStage[] = [];
  let x = 0;
  let previousFirst: string | null = null;
  for (const { stage, columns } of columnsOf(project, facts, options.recheck)) {
    const contains: string[] = [];
    const left = x;
    for (const column of columns) {
      const head = { ...column.head, place: { at: [x, GATE_Y] as [number, number] } };
      boxes.push(head);
      contains.push(head.id);
      let above = head.id;
      for (const task of column.tasks.filter((each) => !each.finished)) {
        const box = taskBox(
          task,
          stage.id,
          { near: { of: above, side: "bottom", gap: TASK_GAP } },
          column.serves,
          undefined,
        );
        boxes.push(box);
        contains.push(box.id);
        above = box.id;
      }
      const finished = column.tasks.filter((each) => each.finished);
      if (finished.length > 0) {
        const stackId = `s-${head.id}`;
        const collapsed = options.finished === "stacked" && !options.open.includes(stackId);
        const cards = finished.map((task, index) => {
          const box = taskBox(
            task,
            stage.id,
            { near: { of: above, side: "bottom", gap: index === 0 ? STACK_GAP : TASK_GAP } },
            column.serves,
            stackId,
          );
          above = box.id;
          return box;
        });
        boxes.push(...cards);
        // A collapsed stack shows its top card alone, so only that one widens the stage's frame.
        contains.push(...(collapsed ? cards.slice(0, 1) : cards).map((card) => card.id));
        stacks.push({
          id: stackId,
          title: m.projectMapStackTitle({ count: finished.length }),
          contains: cards.map((card) => card.id),
          collapsed,
        });
      }
      x += PROJECT_COLUMN;
    }
    const width = columns.length * PROJECT_COLUMN - (PROJECT_COLUMN - PROJECT_BOX);
    const here = view.gates.filter((reading) => reading.gate.stage === stage.id);
    const first = columns[0]?.head.id ?? "";
    frames.push({
      id: `f-${stage.id}`,
      title: fittedFrameTitle(`${stage.name}${FACT_GAP}${stage.line}`, width + FRAME_PADDING * 2),
      contains,
      stage: stage.id,
    });
    stages.push({
      id: stage.id,
      name: stage.name,
      passing: here.filter((reading) => reading.latest?.status === "passes").length,
      total: here.length,
      now: (view.next ?? view.stage) === stage.id,
      frame: `f-${stage.id}`,
      first,
    });
    if (previousFirst) wires.push({ from: previousFirst, to: first, drawn: false });
    previousFirst = first;
    x = left + width + STAGE_GAP;
  }
  const right = Math.max(x - STAGE_GAP, NOW_BOX);
  const toward = view.next ?? view.stage;
  const towardStage = toward ? stageOf(facts.ladder, toward) : null;
  const here = view.gates.filter((reading) => reading.gate.stage === toward);
  const passing = here.filter((reading) => reading.latest?.status === "passes").length;
  const last = lastChecked(view);
  const nowTitle = !towardStage
    ? m.projectMapNowNotChecked()
    : view.next
      ? m.projectMapNowWorking({ stage: towardStage.name })
      : m.projectMapNowReached({ stage: towardStage.name });
  const nowLines = [
    towardStage
      ? m.projectMapNowPassing({
          passing: formatNumber(passing),
          total: formatNumber(here.length),
          stage: towardStage.name,
        })
      : m.projectMapNoResults(),
    last === null ? m.projectMapNotCheckedYet() : m.projectMapNowChecked({ date: day(last) }),
  ];
  const toGo = gatesToGo(view);
  boxes.push({
    id: "now",
    kind: "now",
    stage: toward,
    title: fittedTitle(nowTitle, NOW_BOX, 2),
    lines: nowLines.map((line) => fittedLine(line, NOW_BOX)),
    place: { at: [0, 0] },
    width: NOW_BOX,
    lit: true,
    text: [nowTitle, ...nowLines].join(" "),
    says: [
      [nowTitle, ...nowLines].join(FACT_GAP),
      goalSays(toGo, view.goal ? stageOf(facts.ladder, view.goal.stage).name : null),
    ],
    look: { kind: "now" },
  });
  if (view.goal) {
    const goalStage = stageOf(facts.ladder, view.goal.stage);
    const words = view.goal.words.trim();
    const title = m.projectMapGoal({ stage: goalStage.name });
    boxes.push({
      id: "goal",
      kind: "goal",
      stage: view.goal.stage,
      title: fittedTitle(title, NOW_BOX, 2),
      lines: [goalStage.line, ...(words ? [words] : [])].map((line) => fittedLine(line, NOW_BOX)),
      place: { at: [Math.max(right - NOW_BOX, NOW_BOX + 200), 0] },
      width: NOW_BOX,
      text: [title, goalStage.line, words].join(" "),
      says: [
        m.projectMapSaysGoal({ stage: goalStage.name, project: view.name, line: goalStage.line }),
        words || m.projectMapSaysGoalNoWords(),
      ],
      look: { kind: "goal", dashed: true },
    });
    wires.push({
      from: "now",
      to: "goal",
      label: toGo === 0 ? m.projectMapGoalReached() : m.projectMapGatesToGo({ count: toGo }),
      drawn: true,
    });
  }
  return {
    label: m.projectMapProjectLabel({ project: view.name }),
    boxes,
    frames,
    stacks,
    wires,
    stages,
    inner: [],
  };
}
