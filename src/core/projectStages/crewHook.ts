import {
  EVIDENCE_CHARS,
  ProjectStagesRefusal,
  type ProjectStagesView,
  projectResultChangeSchema,
} from "@shared/projectStages";
import type { ProjectGatesInput } from "./projectGatesTool";
import type { ProjectStagesService } from "./service";

/**
 * What a crewmate's `project_gates` call asks of the home (docs/project-stages.md,
 * "Gate results"): its answers are words the model reads, and a refusal says
 * what passes.
 */
export type ProjectGatesHost = {
  service: ProjectStagesService;
  projects: {
    list(): { id: string; key: string; name: string; archivedAt: number | null }[];
  };
};

export function projectGatesHook(
  host: ProjectGatesHost,
  task: { key: string; projectId: string },
): (input: ProjectGatesInput) => Promise<string> {
  return async (input) => {
    try {
      const project = resolveProject(host, task.projectId, input.project);
      if (input.action === "read") return words(await host.service.read(project.id), project);
      const parsed = projectResultChangeSchema.safeParse({
        op: "result",
        projectId: project.id,
        gateId: input.gate,
        status: input.status,
        evidence: input.evidence,
        commit: input.commit,
        task: task.key,
      });
      if (!parsed.success)
        // i18n-exempt: a refusal served to the crewmate
        return `Not recorded: ${parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "call"} ${issue.message}`)
          .join("; ")}. Evidence is one line of at most ${EVIDENCE_CHARS} characters (you sent ${
          input.evidence?.length ?? 0
        }) and commit is the full or abbreviated hexadecimal id the check ran on.`;
      const { done } = await host.service.change(parsed.data, { setter: "firstmate" });
      // i18n-exempt: served to the crewmate
      return `Recorded: ${project.name}, ${String(done.gate)}: ${String(done.status)}.`;
    } catch (caught) {
      // i18n-exempt: served to the crewmate
      if (caught instanceof ProjectStagesRefusal) return `Not recorded: ${caught.message}`;
      throw caught;
    }
  };
}

function resolveProject(host: ProjectGatesHost, own: string, named: string | undefined) {
  const all = host.projects.list().filter((p) => p.archivedAt === null);
  const wanted = named?.trim().toLowerCase();
  const project = wanted
    ? all.find((p) => p.key.toLowerCase() === wanted || p.name.toLowerCase() === wanted)
    : all.find((p) => p.id === own);
  if (!project)
    throw new ProjectStagesRefusal(
      // i18n-exempt: a refusal served to the crewmate
      `There is no project ${named ?? own}. Projects: ${all.map((p) => p.name).join(", ")}.`,
    );
  return project;
}

function words(
  read: { on: boolean; projects: ProjectStagesView[] },
  project: { id: string; name: string },
): string {
  // i18n-exempt: served to the crewmate
  if (!read.on) return "Project map is off in Settings, so there is nothing to read or record.";
  const view = read.projects.find((p) => p.projectId === project.id);
  // i18n-exempt: served to the crewmate
  if (!view) return `${project.name} has no project map.`;
  // i18n-exempt: served to the crewmate
  const lines = [
    `${project.name}: stage ${view.stage ?? "none yet"}, track ${view.track?.name ?? "none"}, goal ${
      view.goal ? `${view.goal.stage} - ${view.goal.words}` : "not set"
    }.`,
    ...view.gates.map((reading) => {
      const latest = reading.latest;
      // i18n-exempt: served to the crewmate
      const since = latest?.commitsSince == null ? "" : `, ${latest.commitsSince} commits since`;
      const result = latest
        ? // i18n-exempt: served to the crewmate
          `${latest.status} at ${latest.commit.slice(0, 9)}${since}: ${latest.evidence}`
        : // i18n-exempt: served to the crewmate
          "not checked";
      // i18n-exempt: served to the crewmate
      return `- ${reading.gate.stage} / ${reading.gate.id}: ${reading.gate.name}. How: ${reading.gate.how} Latest: ${result}`;
    }),
  ];
  return lines.join("\n");
}
