import { z } from "zod";
import type { ActionLine } from "./actions";
import { repoMoveTargetSchema } from "./repos";
import type { ProjectView } from "./tasks";

/** The catalog line that moves repositories between projects (docs/fleet.md). */
export const projectMoveLines = {
  // Repositories join another project with their tasks, keys kept (INF-5005,
  // docs/fleet.md "Moving a repository to another project"): asked, through
  // the app's move card unless the captain's exact words named the move.
  "project-move": {
    area: "projects",
    tier: "asked",
    change: "inf:repos:move",
    current: "inf:projects:list",
    value: z.strictObject({
      repoIds: z.array(z.string().min(1)).min(1),
      project: repoMoveTargetSchema,
    }),
    line: "Move repositories (repoIds from the current projects) into another project: project is its task key, or {own:true} for a project of their own (one repository; key only when the captain chose one). Each keeps its name, folder and settings, and its tasks join with their keys; an emptied project leaves the list with its automations moving along. Combine projects this way, never by removing and adding back. Exact captain words apply; otherwise the app asks on its move card.",
    toRequest: (v) => [v.repoIds, v.project],
    readValue: (c) => ({
      projects: (c as ProjectView[])
        .filter((project) => !project.archived && (project.repos?.length ?? 0) > 0)
        .map(({ key, name, repos }) => ({
          key,
          name,
          repositories: (repos ?? []).map(({ id, name }) => ({ id, name })),
        })),
    }),
    done: (v) => {
      const moved = (v.repos as { name: string }[]).map((repo) => repo.name);
      const names =
        // i18n-exempt: activity trail line matching sibling project-* actions
        moved.length > 1 ? `${moved.slice(0, -1).join(", ")} and ${moved.at(-1)}` : moved[0];
      // i18n-exempt: activity trail line matching sibling project-* actions
      return `Moved ${names} into ${(v.project as { name: string }).name}`;
    },
  },
} as const satisfies Record<string, ActionLine>;
