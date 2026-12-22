import type { DecisionModels } from "../decisions/decisionModel";
import type { SettingsStore } from "../storage/settingsStore";
import type { TaskService } from "../tasks/taskService";
import type { RepoRegistry } from "../workspace/repoRegistry";
import { ProjectStagesService } from "./service";
import { StageLinker } from "./stageLinker";
import { ProjectStagesStore } from "./store";

/**
 * Starts the project map (docs/project-stages.md): the store, the service
 * every surface asks, and the linker that fills a new task's gate.
 */
export function startProjectStages(input: {
  settings: SettingsStore;
  tasks: TaskService;
  models: DecisionModels;
  repos: Pick<RepoRegistry, "get">;
  now: () => number;
}): { service: ProjectStagesService; linker: StageLinker; stop: () => void } {
  const service = new ProjectStagesService({
    store: new ProjectStagesStore(input.settings),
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
  const stopListening = input.tasks.onChange((change) => linker.heard(change));
  return {
    service,
    linker,
    stop: () => {
      stopListening();
      linker.stop();
    },
  };
}
