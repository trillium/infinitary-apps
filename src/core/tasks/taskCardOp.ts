import { DROP_BEFORE_START } from "@shared/recordDrop";
import { QUEUE_POLICY } from "@shared/taskQueue";
import type { TaskEvent } from "../storage/taskEventStore";
import { START_AGAIN_KEY } from "./taskGraph";
import type { TaskCardClick } from "./taskService";

/**
 * Which button a task card history entry records, read from its typed kind:
 * the steer is Continue, the close of started work is Drop task on it (a
 * cancel request recorded before the one drop is too), the drop before
 * start is the footer's own drop, the start is Start, a start policy the
 * captain set is the task board's queue or unqueue, and a close as done is
 * the record's Close as done.
 */
export function taskCardOp(event: TaskEvent): TaskCardClick["op"] | undefined {
  const data = event.data ?? {};
  switch (event.kind) {
    case "note":
      if (typeof data[START_AGAIN_KEY] === "string") return "start-again";
      // A started task's move into the backlog and out of it (INF-2062).
      if (data.backlog === "entered") return "unqueue-task";
      if (data.backlog === "left") return "start-task";
      return data.startPolicy === QUEUE_POLICY["queue-task"]
        ? "queue-task"
        : data.startPolicy === QUEUE_POLICY["unqueue-task"]
          ? "unqueue-task"
          : undefined;
    case "steered":
      return "continue-task";
    case "interrupted":
      return data.effect === "aborted-turn" || data.effect === "abort-failed" || data.backlog
        ? undefined
        : "stop-task";
    case "status":
      if (data.status === "done") return "close-done";
      // Drop task closes the record by the one drop: before the work
      // started it is the footer's own drop, after it the stop.
      if (data[DROP_BEFORE_START] === true) return "drop-task";
      return data.status === "dropped" ? "stop-task" : "start-task";
    default:
      return undefined;
  }
}
