import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { CoreServices } from "../coreServices";

type ProjectStagesHandlers = {
  [C in Extract<
    CoreInvokeChannel,
    `inf:project-stages:${string}` | `inf:settings:project-map:${string}`
  >]: (...args: InvokeRequest<C>) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/** The project map's requests (docs/project-stages.md); the core dispatcher validates them first. */
export function projectStagesHandlers(
  services: Pick<CoreServices, "projectStages" | "broadcastEvent">,
): ProjectStagesHandlers {
  const started = () => {
    if (!services.projectStages) throw new Error("Infinitary is still starting.");
    return services.projectStages;
  };
  const stages = () => started().service;
  return {
    "inf:project-stages:get": (projectId) => stages().read(projectId),
    "inf:project-stages:canvas": (args) => started().canvases.read(args),
    "inf:project-stages:figure": (projectId) => started().canvases.figure(projectId ?? undefined),
    // Pointing, as show-task does (primitives/app-actions.md): the window opens the Map view, and nothing is stored.
    "inf:project-stages:show": (projectId) => {
      const project = started().canvases.shown(projectId);
      services.broadcastEvent({
        type: "project_map_shown",
        ...(project ? { projectId: project.id } : {}),
      });
      return { project };
    },
    // The first mate acts on the captain's ask, so a link it writes is the first mate's.
    "inf:project-stages:change": (change) => stages().change(change, { setter: "firstmate" }),
    "inf:settings:project-map:get": () => ({ on: stages().on() }),
    "inf:settings:project-map:set": ({ on }) => {
      stages().setOn(on);
      return { on: stages().on() };
    },
  };
}
