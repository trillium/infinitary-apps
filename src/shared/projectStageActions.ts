import { z } from "zod";
import type { ActionLine } from "./actions";
import {
  type ProjectMapSetting,
  type ProjectStagesChangeResult,
  type ProjectStagesRead,
  projectMapSettingSchema,
  projectStagesChangeSchema,
} from "./projectStages";

/**
 * The first mate's lines for the project map (docs/project-stages.md): one
 * for the ladder, goals, tracks, project gates and task links, which the
 * captain rewrites by asking, and one for the Project map setting. A gate
 * result is not here: a crewmate records it with its own command, and the
 * first mate never judges a gate.
 */
/** An Activity title for one change, naming what changed. */
// i18n-exempt: an operation's saved title, written in English like every catalog line's done
function projectMapDone(v: Record<string, unknown>): string {
  const name = (key: string) => String(v[key]);
  switch (v.op) {
    case "stage":
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return `Project map: changed the stage ${name("stage")}`;
    case "gate":
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return `Project map: ${v.replaced ? "rewrote" : "added"} the shared gate ${name("gate")}`;
    case "remove-gate":
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return `Project map: removed the shared gate ${name("gate")}`;
    case "track":
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return `Project map: ${v.replaced ? "rewrote" : "added"} the track ${name("track")}`;
    case "remove-track":
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return `Project map: removed the track ${name("track")}`;
    case "goal":
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return `Project map: ${name("project")} now heads for ${name("stage")}`;
    case "clear-goal":
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return `Project map: cleared the goal of ${name("project")}`;
    case "project-track":
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return `Project map: ${name("project")} is on ${v.track ? `the track ${name("track")}` : "no track"}`;
    case "project-gate":
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return `Project map: added the gate ${name("gate")} to ${name("project")}`;
    case "remove-project-gate":
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return `Project map: removed the gate ${name("gate")} from ${name("project")}`;
    case "link":
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return `Project map: linked ${name("task")} to ${v.gate ? name("gate") : `the stage ${name("aim")}`}`;
    case "unlink":
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return `Project map: unlinked ${name("task")}`;
    default:
      // i18n-exempt: a saved Activity title, English like every catalog line's done
      return "Project map: changed";
  }
}

export const projectStageLines = {
  "project-stages": {
    area: "projects",
    tier: "asked",
    change: "inf:project-stages:change",
    current: "inf:project-stages:get",
    value: projectStagesChangeSchema,
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Change the project map when asked. Its current value lists the shared ladder (five stages, each gate with how it is checked), the tracks, and for each project its name, stage, next stage, goal, track, how many gates pass and are due, and its own gate ids. For one project's gate results (status, evidence, commit, commits since, date, checking task) and task links, read project.map with that project's id with app_state, and say which gates are left from it. A track's own gates replace all the shared ones for projects on it. stage: rename a stage or its one line; gate: add or rewrite a shared gate (id, name, how, stage); remove-gate: gateId; track: add or rewrite a track (id, name, last stage, optional own gates); remove-track: trackId; goal: projectId, the stage it heads for and the captain's words for what it should become; clear-goal; project-track: a project's track or null; project-gate and remove-project-gate: a gate of one project's own; link: taskId with one gate id or one aim stage; unlink: taskId. The stage a project is in is worked out from recorded results: never say a gate passes yourself; a read-only crew task checks gates and records results.",
    toRequest: (v) => [v],
    readValue: (c) => {
      const read = c as ProjectStagesRead;
      return {
        on: read.on,
        stages: read.ladder.stages,
        gates: read.ladder.gates,
        tracks: read.tracks,
        projects: read.projects.map((p) => ({
          projectId: p.projectId,
          name: p.name,
          stage: p.stage,
          next: p.next,
          goal: p.goal,
          track: p.track?.id ?? null,
          passing: p.passing,
          gateCount: p.gates.length,
          ownGates: p.ownGates,
        })),
      };
    },
    trailOf: (_args, result) => (result as ProjectStagesChangeResult).done,
    done: (v) => projectMapDone(v),
  },
  "project-map": {
    area: "projects",
    tier: "asked",
    change: "inf:settings:project-map:set",
    current: "inf:settings:project-map:get",
    value: projectMapSettingSchema,
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn Project map on or off when asked: on (the default) keeps stages, goals, gate results and task links, and lets the crew record results; off refuses those changes and reads none, and keeps everything saved.",
    toRequest: (v) => [{ on: v.on as boolean }],
    readValue: (c) => ({ on: (c as ProjectMapSetting).on }),
    // i18n-exempt: an operation's saved title, written in English like every catalog line's done
    done: (v) => `Project map ${v.on ? "on" : "off"}`,
  },
  "show-project-map": {
    area: "projects",
    tier: "asked",
    change: "inf:project-stages:show",
    current: "inf:settings:project-map:get",
    value: z.strictObject({ project: z.string().trim().min(1).max(64).optional() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Open the project map in the captain's window when they ask to see it: the task board's Map view, every project by stage, or with project (its id, key or name) that one project's gates and the tasks under them. It changes nothing and makes no card; to draw the map on a card instead, read project.canvas with app_state and put its figure in the card's body as it is.",
    toRequest: (v) => [v.project as string | undefined],
    readValue: (c) => ({ on: (c as ProjectMapSetting).on }),
    trailOf: (_args, result) => ({
      name: (result as { project: { name: string } | null }).project?.name ?? "",
    }),
    // i18n-exempt: an operation's saved title, written in English like every catalog line's done
    done: (v) => `opened the project map${v.name ? ` on ${String(v.name)}` : ""}`,
  },
} as const satisfies Record<string, ActionLine>;
