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
export const projectStageLines = {
  "project-stages": {
    area: "projects",
    tier: "asked",
    change: "inf:project-stages:change",
    current: "inf:project-stages:get",
    value: projectStagesChangeSchema,
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Change the project map when asked. Its current value lists the shared ladder (five stages, each gate with how it is checked), the tracks, and each project's stage, goal, track and gate results. stage: rename a stage or its one line; gate: add or rewrite a shared gate (id, name, how, stage); remove-gate: gateId; track: add or rewrite a track (id, name, last stage, optional own gates); remove-track: trackId; goal: projectId, the stage it heads for and the captain's words for what it should become; clear-goal; project-track: a project's track or null; project-gate and remove-project-gate: a gate of one project's own; link: taskId with one gate id or one aim stage; unlink: taskId. The stage a project is in is worked out from recorded results: never say a gate passes yourself; a read-only crew task checks gates and records results.",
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
          stage: p.stage,
          next: p.next,
          goal: p.goal,
          track: p.track?.id ?? null,
          passing: p.passing,
          of: p.gates.length,
        })),
      };
    },
    trailOf: (_args, result) => (result as ProjectStagesChangeResult).done,
    // i18n-exempt: an operation's saved title, written in English like every catalog line's done
    done: (v) => `Project map: ${String(v.op)}${v.project ? ` for ${String(v.project)}` : ""}`,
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
} as const satisfies Record<string, ActionLine>;
