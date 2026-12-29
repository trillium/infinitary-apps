import type { WorkInvokeChannel } from "@shared/ipc";
import type { SentToolCall } from "@shared/toolActivity";
import { contractChange, listsChange } from "../connection/contractChanges";
import type { HomeLink } from "../devices/homeLink";
import { KeyedTurns } from "../keyedTurns";
import { PERSON_CALLER, sendToolActivity, type ToolCaller } from "./toolActivity";

/**
 * How the calls a computer runs reach the feed its home keeps
 * (docs/tool-activity.md, "Calls on other computers"): a computer that runs
 * work sends its crewmates' calls, and a window that controls a first mate
 * elsewhere sends what its command door ran for the person. Each call goes
 * in a request of its own, after the one before it under the same key has
 * settled, so calls arrive in the order they ended; one the home does not
 * answer is dropped, since a call is said once.
 */

/** The home keeps calls other computers send (`tool-activity-elsewhere.md`). */
export const TOOL_ACTIVITY_ELSEWHERE = contractChange("tool-activity-elsewhere");

/**
 * Sends each tool call and command of a task held here to its home, while the
 * home lists the change; returns the stop. Other callers stay unsent: no one
 * else runs calls in a computer's work run.
 */
export function sendTaskCallsHome(
  tell: (channel: WorkInvokeChannel, args: unknown) => Promise<unknown>,
  homeChanges: (() => readonly string[] | null) | undefined,
): () => void {
  const turns = new KeyedTurns();
  return sendToolActivity((caller: ToolCaller, call) => {
    if (typeof caller === "string") return false;
    if (!listsChange(homeChanges?.() ?? null, TOOL_ACTIVITY_ELSEWHERE)) return false;
    const { task } = caller;
    turns.run(task, () => tell("inf:work:tool-activity", [{ task, call }])).catch(() => undefined);
    return true;
  });
}

/**
 * Sends each command this computer's own door runs for the person to the
 * first mate its window controls, through `send`; returns the stop. The door
 * refuses every crew program before it runs, so the person is its only caller.
 */
export function sendDoorCallsHome(send: (call: SentToolCall) => Promise<unknown>): () => void {
  const turns = new KeyedTurns();
  return sendToolActivity((caller, call) => {
    if (caller !== PERSON_CALLER) return false;
    turns.run("door", () => send(call)).catch(() => undefined);
    return true;
  });
}

/**
 * One command the door ran, over a window's link, while its first mate lists
 * the change; an older one hears nothing.
 */
export async function sendDoorCall(
  link: Pick<HomeLink, "invoke" | "state">,
  call: SentToolCall,
): Promise<void> {
  if (!listsChange(link.state().homeChanges, TOOL_ACTIVITY_ELSEWHERE)) return;
  await link.invoke("inf:tool-activity:ran", [{ call }]);
}
