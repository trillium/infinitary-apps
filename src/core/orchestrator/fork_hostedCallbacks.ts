import { secretsCatalogOf } from "../axi/fork_secretsStorage";
import type { CrewmateSpec } from "./crewSession";
import type { CrewSupervisorOptions } from "./crewSupervisorOptions";

/**
 * What a task whose shell a crew host holds is served beside the hooks of a
 * crewmate here, whose own channel has each of them whole
 * (docs/helper/fork_crew-host.md).
 */
export function hostedCallbacks(
  { secrets, clientCopy }: Pick<CrewSupervisorOptions, "secrets" | "clientCopy">,
  taskId: string,
): Pick<CrewmateSpec, "clientCopyPage" | "secretsCatalog" | "secretUses"> {
  const command = secrets?.forTask(taskId);
  return {
    ...(clientCopy ? { clientCopyPage: clientCopy } : {}),
    ...(command ? { secretsCatalog: secretsCatalogOf(command) } : {}),
    ...(command && secrets?.elsewhere ? { secretUses: secrets.elsewhere(taskId) } : {}),
  };
}
