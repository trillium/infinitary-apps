import {
  FAST_PATH_NORMAL_PRIORITY,
  FAST_PATH_PRIORITY,
  fastPathActivity,
  fastPathClosedRefusal,
  fastPathMissingRefusal,
} from "@shared/taskFastPath";
import type { TaskWriter } from "./taskWriter";

export type FastPathResult = { ok: true; changed: boolean } | { ok: false; text: string };

/** The statuses with no heavy run left to put first. */
const CLOSED = new Set(["done", "dropped"]);

const validBack = (p: unknown): p is number =>
  typeof p === "number" && Number.isInteger(p) && p >= 1 && p <= 3;

/**
 * The priority a leave restores: the latest priority other than 0 the task
 * had, read newest first from its history. A press entry keeps the priority
 * it replaced; a later priority edit, such as the first mate's, wins over an
 * earlier press. Normal when none, such as a priority 0 set from the start.
 */
function priorityBeforePress(writer: TaskWriter, id: string): number {
  const entries = writer.events.listFor(id);
  for (let at = entries.length - 1; at >= 0; at--) {
    const data = entries[at]?.data as
      | { fastPath?: unknown; from?: unknown; changes?: { priority?: unknown } }
      | null
      | undefined;
    if (data?.fastPath === "on") {
      if (validBack(data.from)) return data.from;
      continue;
    }
    if (validBack(data?.changes?.priority)) return data.changes.priority;
  }
  return FAST_PATH_NORMAL_PRIORITY;
}

/**
 * The captain's fast-path press (`inf:task:fast-path`): on writes priority 0
 * through the record's one writer, and keeps the priority it had in the
 * history entry it writes; off writes back the latest priority other than 0
 * the history holds (`priorityBeforePress`), or normal. It
 * writes nothing else, so the home's line and each work computer's order
 * follow the priority write as they follow any other (`ComputerLoads.follow`).
 * Pressing it where it already is, or leaving it where it is not, changes nothing.
 */
export function setTaskFastPath(
  writer: TaskWriter,
  id: string,
  on: boolean,
  input: { actor: "captain"; panel?: string | undefined },
): FastPathResult {
  const run = writer.write((): FastPathResult => {
    const record = writer.store.get(id);
    if (!record) return { ok: false, text: fastPathMissingRefusal(id) };
    if (CLOSED.has(record.status)) return { ok: false, text: fastPathClosedRefusal(id) };
    const now = record.priority ?? FAST_PATH_NORMAL_PRIORITY;
    if ((now === FAST_PATH_PRIORITY) === on) return { ok: true, changed: false };
    const next = on ? FAST_PATH_PRIORITY : priorityBeforePress(writer, id);
    const at = writer.now();
    writer.patch(id, { priority: next, updatedAt: at });
    writer.addEvent({
      taskId: id,
      at,
      actor: input.actor,
      kind: "note",
      text: fastPathActivity(on, next),
      data: {
        fastPath: on ? "on" : "off",
        ...(on ? { from: now } : { restored: next }),
        ...(input.panel ? { panel: input.panel } : {}),
      },
      feed: false,
    });
    return { ok: true, changed: true };
  });
  return run();
}
