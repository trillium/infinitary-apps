import { GATE_STATUSES } from "@shared/projectStages";
import { Type } from "typebox";
import { callWithSignal, crewmateTool, stringEnum } from "../session/tools";

/**
 * The crew's way to read a project's release gates and record what a check
 * found (docs/project-stages.md, "Gate results"). The app works the stage out
 * of the recorded results and never judges a gate: the crewmate checks it,
 * with a method the gate names, and records passes, partly, fails or
 * unchecked with one line of evidence and the commit the check ran on.
 */
export type ProjectGatesInput = {
  action: "read" | "record";
  project?: string;
  gate?: string;
  status?: (typeof GATE_STATUSES)[number];
  evidence?: string;
  commit?: string;
};

// i18n-exempt: a tool definition served to the crewmate's model
export const PROJECT_GATES_TOOL = crewmateTool({
  name: "project_gates",
  label: "Project gates",
  description:
    "Read a project's release gates, or record what a check of one found. read lists the project's stage, goal and each gate with how it is checked and its latest result. record adds one result to a gate's history: gate id, status (passes, partly, fails or unchecked), one line of evidence, and the commit the check ran on. Record only what you checked yourself, never a guess; the app works the stage out of results. The project defaults to your task's.",
  parameters: Type.Object({
    action: stringEnum(["read", "record"] as const),
    project: Type.Optional(
      Type.String({ description: "A project's name or key; your task's by default" }),
    ),
    gate: Type.Optional(Type.String({ description: "record: the gate's id from read" })),
    status: Type.Optional(stringEnum(GATE_STATUSES)),
    evidence: Type.Optional(
      Type.String({
        description: "record: one line saying what you saw and where, 300 characters at most",
      }),
    ),
    commit: Type.Optional(Type.String({ description: "record: the commit the check ran on" })),
  }),
  bind: ({ onProjectGates }) =>
    onProjectGates &&
    (async (params, signal) => ({
      text: await callWithSignal(onProjectGates, [params as ProjectGatesInput], signal),
    })),
});
