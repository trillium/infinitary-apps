import type { WorkInvokeChannel } from "@shared/ipc";
import {
  CREW_CALLER,
  PERSON_CALLER,
  SENT_CALLS_MAX,
  type SentToolCall,
} from "@shared/toolActivity";
import { contractChange, listsChange } from "../connection/contractChanges";
import type { HomeLink } from "../devices/homeLink";
import { sendToolActivity, TOOL_ACTIVITY_KEPT, type ToolCaller } from "./toolActivity";

/**
 * How the calls a computer runs reach the feed its home keeps
 * (docs/tool-activity.md, "Calls on other computers"): a computer that runs
 * work sends its crewmates' calls, and a window that controls a first mate
 * elsewhere sends what its command door ran.
 */

/** The home keeps calls other computers send (`tool-activity-elsewhere.md`). */
export const TOOL_ACTIVITY_ELSEWHERE = contractChange("tool-activity-elsewhere");

/**
 * Calls waiting to go home, one queue per key: each queue sends one request
 * at a time, in order, and a request that fails is dropped, since a call is
 * said once and never again. A queue keeps at most what the feed keeps.
 */
class SendQueue<K> {
  private readonly waiting = new Map<K, SentToolCall[]>();
  private readonly sending = new Set<K>();
  private stopped = false;

  constructor(private readonly send: (key: K, calls: SentToolCall[]) => Promise<unknown>) {}

  add(key: K, call: SentToolCall): void {
    if (this.stopped) return;
    const queue = this.waiting.get(key) ?? [];
    queue.push(call);
    if (queue.length > TOOL_ACTIVITY_KEPT) queue.splice(0, queue.length - TOOL_ACTIVITY_KEPT);
    this.waiting.set(key, queue);
    this.next(key);
  }

  stop(): void {
    this.stopped = true;
    this.waiting.clear();
  }

  private next(key: K): void {
    if (this.sending.has(key)) return;
    const queue = this.waiting.get(key);
    if (!queue?.length) {
      this.waiting.delete(key);
      return;
    }
    const calls = queue.splice(0, SENT_CALLS_MAX);
    this.sending.add(key);
    // A call that ends while a request is out waits for it, so calls arrive in the order they ended.
    void this.send(key, calls)
      .catch(() => undefined)
      .finally(() => {
        this.sending.delete(key);
        if (!this.stopped) this.next(key);
      });
  }
}

/**
 * Sends each tool call and command of a task held here to its home, while the
 * home lists the change; returns the stop. Other callers stay unsent: no one
 * else runs calls in a computer's work run.
 */
export function sendTaskCallsHome(
  tell: (channel: WorkInvokeChannel, args: unknown) => Promise<unknown>,
  homeChanges: (() => readonly string[] | null) | undefined,
): () => void {
  const queue = new SendQueue<string>((task, calls) =>
    tell("inf:work:tool-activity", [{ task, calls }]),
  );
  const stopSending = sendToolActivity((caller: ToolCaller, call) => {
    if (typeof caller === "string") return false;
    if (!listsChange(homeChanges?.() ?? null, TOOL_ACTIVITY_ELSEWHERE)) return false;
    queue.add(caller.task, call);
    return true;
  });
  return () => {
    stopSending();
    queue.stop();
  };
}

/** A call the command door ran for the person or the crew's programs, as a window sends it. */
export type SentDoorCall = SentToolCall & { caller: typeof PERSON_CALLER | typeof CREW_CALLER };

/**
 * Sends each command this computer's own door runs to the first mate its
 * window controls, through `send`; returns the stop.
 */
export function sendDoorCallsHome(send: (calls: SentDoorCall[]) => Promise<unknown>): () => void {
  const queue = new SendQueue<"door">((_door, calls) => send(calls as SentDoorCall[]));
  const stopSending = sendToolActivity((caller, call) => {
    if (caller !== PERSON_CALLER && caller !== CREW_CALLER) return false;
    queue.add("door", { ...call, caller } as SentDoorCall);
    return true;
  });
  return () => {
    stopSending();
    queue.stop();
  };
}

/**
 * One request of the door's calls over a window's link, while its first mate
 * lists the change; an older one hears nothing.
 */
export async function sendDoorCalls(
  link: Pick<HomeLink, "invoke" | "state">,
  calls: SentDoorCall[],
): Promise<void> {
  if (!listsChange(link.state().homeChanges, TOOL_ACTIVITY_ELSEWHERE)) return;
  await link.invoke("inf:tool-activity:ran", [{ calls }]);
}
