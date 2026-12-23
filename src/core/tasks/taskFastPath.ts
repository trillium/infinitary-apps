import {
  FAST_PATH_NORMAL_PRIORITY,
  FAST_PATH_PRIORITY,
  fastPathActivity,
  fastPathClosedRefusal,
  fastPathMissingRefusal,
} from "@shared/taskFastPath";
import type { TaskWriter } from "./taskWriter";

export type FastPathResult = { ok: true; changed: boolean } | { ok: false; text: string };

/** Whether work is still open or running: a closed task has no heavy run to put first. */
const CLOSED = new Set(["done", "dropped"]);

/**
 * The priority a leave restores: the one the latest press recorded in its
 * history entry, or normal when the newest fast-path entry is a leave or none
 * exists, such as a priority 0 the first mate set.
 */
function priorityBeforePress(writer: TaskWriter, id: string): number {
  const entries = writer.events.listFor(id);
  for (let at = entries.length - 1; at >= 0; at--) {
    const data = entries[at]?.data as { fastPath?: unknown; from?: unknown } | null | undefined;
    if (data?.fastPath === "off") break;
    if (data?.fastPath !== "on") continue;
    const from = data.from;
    if (typeof from === "number" && Number.isInteger(from) && from >= 0 && from <= 3 && from !== 0)
      return from;
    break;
  }
  return FAST_PATH_NORMAL_PRIORITY;
}

/**
 * The captain's fast-path press (`inf:task:fast-path`): on writes priority 0
 * through the record's one writer, and keeps the priority it had in the
 * history entry it writes; off writes back that priority, or normal. It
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
