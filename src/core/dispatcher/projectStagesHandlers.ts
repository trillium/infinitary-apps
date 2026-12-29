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
  services: Pick<CoreServices, "projectStages">,
): ProjectStagesHandlers {
  const stages = () => {
    if (!services.projectStages) throw new Error("Infinitary is still starting.");
    return services.projectStages.service;
  };
  return {
    "inf:project-stages:get": (projectId) => stages().read(projectId),
    // The first mate acts on the captain's ask, so a link it writes is the first mate's.
    "inf:project-stages:change": (change) => stages().change(change, { setter: "firstmate" }),
    "inf:settings:project-map:get": () => ({ on: stages().on() }),
    "inf:settings:project-map:set": ({ on }) => {
      stages().setOn(on);
      return { on: stages().on() };
    },
  };
}
