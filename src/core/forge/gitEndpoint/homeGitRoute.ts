import { join } from "node:path";
import type { HostCapabilities } from "../../host";
import type { AppPaths } from "../../paths";
import type { TaskService } from "../../tasks/taskService";
import type { RepoRegistry } from "../../workspace/repoRegistry";
import type { ForgeSignIns } from "../signIns";
import { type GitRouteHandle, isRepository, openGitRoute } from "./openGitRoute";

/**
 * The home's git route (docs/forge.md, "Crew git through the app"): every
 * child's git reaches a host the app signs in to through the app's git
 * endpoint, which alone adds the sign-in. Opened before any child starts.
 */
export function openHomeGitRoute(options: {
  paths: AppPaths;
  app: Pick<HostCapabilities["app"], "packaged" | "resourcesDir" | "appDir">;
  signIns: ForgeSignIns;
}): Promise<GitRouteHandle> {
  const { app, signIns } = options;
  return openGitRoute({
    dir: options.paths.gitEndpointDir,
    helper: app.packaged
      ? join(app.resourcesDir, "git-credential-infinitary")
      : join(app.appDir, "resources", "git-credential-infinitary"),
    signIns,
    packaged: app.packaged,
    resetHosts: () => signIns.gitHosts(),
  });
}

/**
 * What a task's push may move (docs/forge.md, "Crew git through the app"):
 * its recorded branch and each branch it named through the app by opening a
 * change from it; a closed task's key opens nothing.
 */
export function attachHomeGitRoute(
  gitRoute: GitRouteHandle,
  tasks: TaskService,
  repos: RepoRegistry,
): void {
  gitRoute.attach({
    ownedBranches: (taskId) => {
      const task = tasks.get(taskId);
      const declared = tasks
        .changesFor(taskId)
        .filter((change) => change.raisedBy.task === taskId)
        .map((change) => change.head.branch);
      return [...(task?.branch ? [task.branch] : []), ...declared];
    },
    workingBranches: (forgeHost, repository) =>
      repos
        .list()
        .flatMap((repo) =>
          repo.workingBranch && isRepository(repo.origin ?? undefined, forgeHost, repository)
            ? [repo.workingBranch]
            : [],
        ),
  });
  tasks.onChange((change) => {
    for (const taskId of change.removed) gitRoute.endpoint.revoke(taskId);
    for (const taskId of change.taskIds) {
      const status = tasks.get(taskId)?.status;
      if (status === "done" || status === "dropped") gitRoute.endpoint.revoke(taskId);
    }
  });
}
