import { hostedCrew } from "../crewHost/fork_hostedCrew";
import type { TaskWriter } from "./taskWriter";

/**
 * The boot's interrupt of every turn a dead process left running
 * (`TaskStore.interruptLeftRunning`): one whose conversation a crew host holds
 * went on without that process, so its row stays as it was, as another
 * computer's does (docs/helper/fork_crew-host.md).
 */
export function interruptLeftRunning(writer: TaskWriter): void {
  const { store } = writer;
  writer.write(() => {
    const going = store
      .getMany(hostedCrew()?.held() ?? [])
      .filter(({ status }) => status === "active")
      .filter(({ activity }) => activity === "running" || activity === "starting");
    store.interruptLeftRunning(writer.now());
    for (const { id, activity, updatedAt } of going) store.update(id, { activity, updatedAt });
  })();
}
