import type { Held } from "../helper/sessionHostHeld";
import type { WorkingCopyHost } from "../helper/workingCopyOrders";

/**
 * Lets a task's conversation go while its host runs on, so another crew host
 * opens it next from what its folder keeps (docs/helper/fork_crew-host.md).
 * It takes its turn among the task's orders, and answers false, the task still
 * held, while the conversation works or the app has not kept every event.
 */
export async function letHeldGo(
  task: string,
  holding: Map<string, Held>,
  host: Pick<WorkingCopyHost<Held>, "busy" | "releaseConversation" | "tasks">,
): Promise<boolean> {
  const held = holding.get(task);
  if (!held) return true;
  const going = held.chain.then(async () => {
    if (host.busy(held) || held.state.kept < held.state.seq) return false;
    await host.releaseConversation(held);
    await host.tasks.outboxWritten(task);
    // What the client did as it went was numbered too, and is not the app's yet.
    if (held.state.kept < held.state.seq) return false;
    return holding.delete(task);
  });
  held.chain = going.catch(() => undefined);
  return going;
}
