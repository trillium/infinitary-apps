import type { Held } from "../helper/sessionHostHeld";
import type { WorkingCopyHost } from "../helper/workingCopyOrders";
import type { JobEnds } from "../session/conversationRules";

/**
 * Lets a task's conversation go while its host runs on, so another crew host
 * opens it next from what its folder keeps (docs/helper/fork_crew-host.md).
 * It takes its turn among the task's orders, and answers false, the task still
 * held, while the conversation works or the app has not taken every event.
 * `through` is the newest one it took: its own `kept` moves at turn ends alone,
 * and what a client says between two turns is no later turn's to tell.
 */
export async function letHeldGo(
  task: string,
  holding: Map<string, Held>,
  host: Pick<WorkingCopyHost<Held>, "busy" | "releaseConversation" | "tasks">,
  through: number,
): Promise<boolean> {
  const held = holding.get(task);
  if (!held) return true;
  const untold = () => Math.max(held.state.kept, through) < held.state.seq;
  const going = held.chain.then(async () => {
    if (host.busy(held) || untold()) return false;
    await host.releaseConversation(held);
    await host.tasks.outboxWritten(task);
    // What the client did as it went was numbered too, and is not the app's yet.
    if (untold()) return false;
    return holding.delete(task);
  });
  held.chain = going.catch(() => undefined);
  return going;
}

/** What a `SessionHost` does for a home on this very computer alone. */
export const homeBeside = (held: ReadonlyMap<string, Held>, jobEnds: () => JobEnds) => ({
  /** A turn here stopped where nothing is lost. */
  stopSafely: async (task: string): Promise<void> => {
    const session = held.get(task)?.session;
    await (session?.stopSafely ? session.stopSafely() : session?.abort());
  },
  /** Each job the host this task came from was running as it ended, told to its crewmate as cut. */
  tellCutJobs: (task: string): void => jobEnds().recover(task),
});
