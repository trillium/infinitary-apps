import {
  type Gate,
  type GateReading,
  gatesOf,
  type Ladder,
  latestResult,
  nextStage,
  type ProjectStages,
  type ProjectStagesChange,
  type ProjectStagesChangeResult,
  type ProjectStagesRead,
  ProjectStagesRefusal,
  type ProjectStagesView,
  RESULTS_KEPT,
  STAGE_IDS,
  type StageId,
  stageOf,
  type TaskLink,
  type Track,
} from "@shared/projectStages";
import { defaultBranchName, resolveCommit } from "../workspace/changeReading";
import { countCommits } from "../workspace/unmergedWork";
import type { ProjectStagesStore } from "./store";

/**
 * The project map's one service (docs/project-stages.md): reads each
 * project's stage from its recorded gate results and applies the changes the
 * first mate, a crewmate and the decision model ask. It never judges a gate;
 * it records what a crewmate found and works the stage out of it.
 */

export type ProjectStagesDeps = {
  store: ProjectStagesStore;
  projects: {
    get(id: string): { id: string; name: string; archivedAt: number | null } | undefined;
    list(): { id: string; name: string; archivedAt: number | null }[];
  };
  /** A project's repository folders on this computer. */
  repoDirs: (projectId: string) => string[];
  /** A task's project, or nothing for a task this home does not hold. */
  taskProject: (taskId: string) => string | undefined;
  now: () => number;
  /** The map or a link changed, for the decision filler and readers to catch up. */
  changed?: () => void;
};

/** Who asks a change: a link carries its setter, a result its checking task. */
export type StagesAsker = { setter: "captain" | "firstmate" | "decision"; task?: string };

export class ProjectStagesService {
  constructor(private readonly deps: ProjectStagesDeps) {}

  on(): boolean {
    return this.deps.store.on();
  }

  setOn(on: boolean): void {
    this.deps.store.setOn(on);
    this.deps.changed?.();
  }

  private trackOf(project: ProjectStages): Track | undefined {
    return project.track ? this.deps.store.tracks().find((t) => t.id === project.track) : undefined;
  }

  /** Every gate the project must pass, from its track and own list. */
  gatesFor(projectId: string): Gate[] {
    const project = this.deps.store.project(projectId);
    return gatesOf(this.deps.store.ladder(), this.trackOf(project), project);
  }

  /** The links of one project's tasks. */
  linkOf(taskId: string): TaskLink | undefined {
    const projectId = this.deps.taskProject(taskId);
    return projectId ? this.deps.store.links(projectId)[taskId] : undefined;
  }

  async read(projectId?: string): Promise<ProjectStagesRead> {
    const { store } = this.deps;
    const base = { on: store.on(), ladder: store.ladder(), tracks: store.tracks() };
    if (!base.on) return { ...base, projects: [] };
    const known = this.deps.projects.list().filter((p) => p.archivedAt === null);
    const wanted = projectId ? known.filter((p) => p.id === projectId) : known;
    const projects = await Promise.all(wanted.map((p) => this.view(p.id)));
    return { ...base, projects };
  }

  private async view(projectId: string): Promise<ProjectStagesView> {
    const saved = this.deps.store.project(projectId);
    const track = this.trackOf(saved);
    const gates = gatesOf(this.deps.store.ladder(), track, saved);
    const since = await this.commitsSince(projectId, saved);
    const stage = stageOf(gates, saved);
    const readings: GateReading[] = gates.map((gate) => {
      const latest = latestResult(saved, gate.id);
      return {
        gate,
        latest: latest ? { ...latest, commitsSince: since(latest.commit) } : null,
        history: saved.results[gate.id]?.length ?? 0,
      };
    });
    return {
      projectId,
      goal: saved.goal ?? null,
      track: track ?? null,
      stage,
      next: nextStage(stage, track?.last ?? "release"),
      gates: readings,
      passing: readings.filter((r) => r.latest?.status === "passes").length,
    };
  }

  /** How many commits the main line moved past a commit; null when the folder cannot say. */
  private async commitsSince(
    projectId: string,
    saved: ProjectStages,
  ): Promise<(commit: string) => number | null> {
    const commits = new Set<string>();
    for (const list of Object.values(saved.results)) {
      const last = list.at(-1);
      if (last) commits.add(last.commit);
    }
    const counts = new Map<string, number | null>();
    const dir = this.deps.repoDirs(projectId)[0];
    if (dir && commits.size > 0) {
      try {
        const main = await resolveCommit(dir, `refs/heads/${await defaultBranchName(dir)}`);
        if (main)
          for (const commit of commits)
            counts.set(
              commit,
              (await resolveCommit(dir, commit)) ? await countCommits(dir, [main], [commit]) : null,
            );
      } catch {
        // A folder git cannot read says nothing about movement; the result still shows.
      }
    }
    return (commit) => counts.get(commit) ?? null;
  }

  async change(
    change: ProjectStagesChange,
    asker: StagesAsker,
  ): Promise<ProjectStagesChangeResult> {
    if (!this.deps.store.on())
      throw new ProjectStagesRefusal(
        // i18n-exempt: a refusal served to the first mate and the crew
        "Project map is off in Settings, so stages, goals and gate results are not changed. Turn it on first.",
      );
    const done = await this.apply(change, asker);
    this.deps.changed?.();
    return { done };
  }

  private requireProject(projectId: string) {
    const project = this.deps.projects.get(projectId);
    if (!project || project.archivedAt !== null)
      // i18n-exempt: a refusal served to the first mate and the crew
      throw new ProjectStagesRefusal(`There is no project ${projectId}.`);
    return project;
  }

  private requireGate(projectId: string, gateId: string): Gate {
    const gate = this.gatesFor(projectId).find((g) => g.id === gateId);
    if (!gate) {
      const names = this.gatesFor(projectId)
        .map((g) => g.id)
        .join(", ");
      throw new ProjectStagesRefusal(
        // i18n-exempt: a refusal served to the first mate and the crew
        `This project has no gate ${gateId}. Its gates: ${names || "none"}.`,
      );
    }
    return gate;
  }

  private async apply(
    change: ProjectStagesChange,
    asker: StagesAsker,
  ): Promise<Record<string, unknown>> {
    const { store } = this.deps;
    switch (change.op) {
      case "stage": {
        const ladder = store.ladder();
        const stages = ladder.stages.map((s) =>
          s.id === change.stage
            ? { ...s, name: change.name ?? s.name, line: change.line ?? s.line }
            : s,
        );
        store.setLadder({ ...ladder, stages });
        return { op: change.op, stage: change.stage };
      }
      case "gate": {
        const ladder = store.ladder();
        const others = ladder.gates.filter((g) => g.id !== change.gate.id);
        const replaced = others.length !== ladder.gates.length;
        store.setLadder({ ...ladder, gates: [...others, change.gate] } satisfies Ladder);
        return { op: change.op, gate: change.gate.name, replaced };
      }
      case "remove-gate": {
        const ladder = store.ladder();
        const gate = ladder.gates.find((g) => g.id === change.gateId);
        if (!gate)
          // i18n-exempt: a refusal served to the first mate
          throw new ProjectStagesRefusal(`The shared ladder has no gate ${change.gateId}.`);
        store.setLadder({ ...ladder, gates: ladder.gates.filter((g) => g.id !== gate.id) });
        return { op: change.op, gate: gate.name };
      }
      case "track": {
        const tracks = store.tracks();
        const replaced = tracks.some((t) => t.id === change.track.id);
        store.setTracks([...tracks.filter((t) => t.id !== change.track.id), change.track]);
        return { op: change.op, track: change.track.name, replaced };
      }
      case "remove-track": {
        const tracks = store.tracks();
        const track = tracks.find((t) => t.id === change.trackId);
        if (!track)
          // i18n-exempt: a refusal served to the first mate
          throw new ProjectStagesRefusal(`There is no track ${change.trackId}.`);
        const using = store
          .projectIds()
          .filter((id) => store.project(id).track === track.id)
          .map((id) => this.deps.projects.get(id)?.name ?? id);
        if (using.length > 0)
          throw new ProjectStagesRefusal(
            // i18n-exempt: a refusal served to the first mate
            `${track.name} is the track of ${using.join(", ")}. Move them to another track first.`,
          );
        store.setTracks(tracks.filter((t) => t.id !== track.id));
        return { op: change.op, track: track.name };
      }
      case "goal": {
        const project = this.requireProject(change.projectId);
        const saved = store.project(project.id);
        const track = this.trackOf(saved);
        if (track && STAGE_IDS.indexOf(change.stage) > STAGE_IDS.indexOf(track.last))
          throw new ProjectStagesRefusal(
            // i18n-exempt: a refusal served to the first mate
            `${project.name}'s track ${track.name} ends at ${track.last}, so its goal cannot be ${change.stage}. Change its track or choose a stage up to ${track.last}.`,
          );
        store.setProject(project.id, {
          ...saved,
          goal: { stage: change.stage, words: change.words },
        });
        return { op: change.op, project: project.name, stage: change.stage };
      }
      case "clear-goal": {
        const project = this.requireProject(change.projectId);
        const { goal: _gone, ...rest } = store.project(project.id);
        store.setProject(project.id, rest);
        return { op: change.op, project: project.name };
      }
      case "project-track": {
        const project = this.requireProject(change.projectId);
        const saved = store.project(project.id);
        if (change.trackId !== null) {
          const track = store.tracks().find((t) => t.id === change.trackId);
          if (!track)
            throw new ProjectStagesRefusal(
              // i18n-exempt: a refusal served to the first mate
              `There is no track ${change.trackId}. Tracks: ${
                store
                  .tracks()
                  .map((t) => t.id)
                  .join(", ") || "none"
              }.`,
            );
        }
        const { track: _was, ...rest } = saved;
        store.setProject(project.id, change.trackId ? { ...rest, track: change.trackId } : rest);
        return { op: change.op, project: project.name, track: change.trackId };
      }
      case "project-gate": {
        const project = this.requireProject(change.projectId);
        const saved = store.project(project.id);
        const shared = store.ladder().gates.some((g) => g.id === change.gate.id);
        if (shared)
          throw new ProjectStagesRefusal(
            // i18n-exempt: a refusal served to the first mate
            `${change.gate.id} is a shared gate's id. Give the project's own gate another id.`,
          );
        const gates = [...saved.gates.filter((g) => g.id !== change.gate.id), change.gate];
        store.setProject(project.id, { ...saved, gates });
        return { op: change.op, project: project.name, gate: change.gate.name };
      }
      case "remove-project-gate": {
        const project = this.requireProject(change.projectId);
        const saved = store.project(project.id);
        const gate = saved.gates.find((g) => g.id === change.gateId);
        if (!gate)
          // i18n-exempt: a refusal served to the first mate
          throw new ProjectStagesRefusal(
            `${project.name} has no gate of its own ${change.gateId}.`,
          );
        store.setProject(project.id, {
          ...saved,
          gates: saved.gates.filter((g) => g.id !== gate.id),
        });
        return { op: change.op, project: project.name, gate: gate.name };
      }
      case "link": {
        if ((change.gate === undefined) === (change.aim === undefined))
          throw new ProjectStagesRefusal(
            // i18n-exempt: a refusal served to the first mate
            "A task serves one gate or aims at one stage: give gate or aim, not both and not neither.",
          );
        const projectId = this.deps.taskProject(change.taskId);
        if (!projectId)
          // i18n-exempt: a refusal served to the first mate
          throw new ProjectStagesRefusal(`There is no task ${change.taskId}.`);
        if (change.gate) this.requireGate(projectId, change.gate);
        const links = store.links(projectId);
        const was = links[change.taskId];
        // A decision never overwrites what the captain or the first mate set.
        if (asker.setter === "decision" && was && was.setter !== "decision")
          return { op: change.op, kept: was.setter };
        store.setLinks(projectId, {
          ...links,
          [change.taskId]: {
            ...(change.gate ? { gate: change.gate } : { aim: change.aim as StageId }),
            setter: asker.setter,
          },
        });
        return {
          op: change.op,
          task: change.taskId,
          ...(change.gate ? { gate: change.gate } : { aim: change.aim }),
        };
      }
      case "unlink": {
        const projectId = this.deps.taskProject(change.taskId);
        if (!projectId)
          // i18n-exempt: a refusal served to the first mate
          throw new ProjectStagesRefusal(`There is no task ${change.taskId}.`);
        const { [change.taskId]: _gone, ...rest } = store.links(projectId);
        store.setLinks(projectId, rest);
        return { op: change.op, task: change.taskId };
      }
      case "result": {
        const project = this.requireProject(change.projectId);
        const gate = this.requireGate(project.id, change.gateId);
        const commit = await this.resolveInProject(project.id, change.commit);
        const saved = store.project(project.id);
        const history = saved.results[gate.id] ?? [];
        const next = [
          ...history,
          {
            status: change.status,
            evidence: change.evidence,
            commit,
            at: this.deps.now(),
            ...((change.task ?? asker.task) ? { task: (change.task ?? asker.task) as string } : {}),
          },
        ].slice(-RESULTS_KEPT);
        store.setProject(project.id, { ...saved, results: { ...saved.results, [gate.id]: next } });
        return { op: change.op, project: project.name, gate: gate.name, status: change.status };
      }
    }
  }

  /** The full commit a result names, read from the project's own repository. */
  private async resolveInProject(projectId: string, commit: string): Promise<string> {
    const dirs = this.deps.repoDirs(projectId);
    if (dirs.length === 0)
      throw new ProjectStagesRefusal(
        // i18n-exempt: a refusal served to the crew
        "This project has no repository on this computer to name a commit in.",
      );
    for (const dir of dirs) {
      const full = await resolveCommit(dir, commit);
      if (full) return full;
    }
    throw new ProjectStagesRefusal(
      // i18n-exempt: a refusal served to the crew
      `No repository of this project holds the commit ${commit}. Name the commit the check ran on.`,
    );
  }
}
