import type { Card } from "@shared/cards";
import type { GateRecord } from "../../src/core/connector/cardGate";
import type { TaskRecord } from "../../src/core/storage/taskRecords";
import type { TaskService } from "../../src/core/tasks/taskService";

/**
 * The record the connector's card gate reads, over a connector test's own
 * table of cards, so its tools mark a button by the real `cardHolds`. A task
 * carries no open request, so every consent comes from the button itself; what
 * a task's record adds is proved over the crew's own store in
 * `cardActions.connector.test.ts`.
 */
export function cardTableRecord(
  cards: () => readonly { id: string }[],
  task: (id: string) => Partial<TaskRecord> | undefined = () => undefined,
): GateRecord {
  const tasks = {
    get: task,
    capture: { openCardTaskFor: () => undefined, taskForCard: () => undefined },
    delivery: { allowanceOffer: () => undefined },
  };
  return {
    cards: {
      shown: (id) => cards().find((one) => one.id === id) as Card | undefined,
      runs: { answerable: () => [] },
    },
    options: { tasks: tasks as unknown as TaskService },
  };
}
