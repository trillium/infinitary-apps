import type { DecisionModels } from "../decisions/decisionModel";
import type { SettingsStore } from "../storage/settingsStore";
import type { TaskProtocol } from "../tasks/taskProtocol";
import type { TaskService } from "../tasks/taskService";
import type { RepoRegistry } from "../workspace/repoRegistry";
import { canvasTasksOf, ProjectCanvases } from "./fork_canvas";
import { ProjectStagesService } from "./service";
import { StageLinker } from "./stageLinker";
import { ProjectStagesStore } from "./store";

/**
 * Starts the project map (docs/project-stages.md): the store, the service
 * every surface asks, the linker that fills a new task's gate, and the
 * canvas, which `changed` tells every reader to read again.
 */
export function startProjectStages(input: {
  settings: SettingsStore;
  tasks: TaskService;
  models: DecisionModels;
  repos: Pick<RepoRegistry, "get">;
  now: () => number;
  board: Pick<TaskProtocol, "projects" | "byKeys">;
  changed: (projectId?: string) => void;
}): {
  service: ProjectStagesService;
  linker: StageLinker;
  canvases: ProjectCanvases;
  stop: () => void;
} {
  const service = new ProjectStagesService({
    store: new ProjectStagesStore(input.settings, input.changed),
    projects: input.tasks.projects,
    repoDirs: (projectId) =>
      input.tasks.projects.repositoriesOf(projectId).flatMap((repo) => {
        const path = input.repos.get(repo.id)?.path;
        return path ? [path] : [];
      }),
    taskProject: (taskId) => input.tasks.get(taskId)?.projectId,
    taskKey: (taskId) => input.tasks.get(taskId)?.key,
    now: input.now,
  });
  const linker = new StageLinker({
    tasks: input.tasks,
    service,
    models: input.models,
    goalOf: (task) => task.goal ?? task.intent?.goal ?? "",
  });
  const canvases = new ProjectCanvases({
    service,
    projects: () => input.board.projects(),
    tasks: (taskIds) => {
      const keys = taskIds.flatMap((taskId) => input.tasks.get(taskId)?.key ?? []);
      return keys.length > 0 ? canvasTasksOf(input.board.byKeys(keys), input.now()) : [];
    },
    now: input.now,
    changed: input.changed,
  });
  const stopListening = input.tasks.onChange((change) => linker.heard(change));
  return {
    service,
    linker,
    canvases,
    stop: () => {
      stopListening();
      linker.stop();
      canvases.stop();
    },
  };
}
