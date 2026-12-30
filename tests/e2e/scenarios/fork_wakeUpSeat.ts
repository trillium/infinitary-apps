import { SEAT_RECORD_OPENING } from "../../../src/core/orchestrator/fork_seatWakes";
import type { Scenario } from "../mockProvider";
import { latestServedTurn } from "../providerRequest";

/**
 * A stand-in first mate for the wake-up seat's journey
 * (docs/connector.md, "The wake-up seat"): served a connected program's
 * record of a wake-up it handled, it takes up each choice the record lists
 * as open by steering the task the record names, and leaves a choice listed
 * as done alone. It reads nothing but that one served segment, so a steer it
 * sends shows the record alone holds what a turn needs to carry on.
 * Hermetic replay of what the host serves, not a claim about how a live
 * model reads it.
 */
export { SEAT_RECORD_OPENING };

/** What the stand-in says once it has read a record, so the turn ends. */
export const SEAT_RECORD_READ = "Read the program's record.";

const OPEN_CHOICE = /^\d+\. (.+?)(?: \(about [^)]+\))? - open: /gm;
const DONE_CHOICE = /^\d+\. (.+?)(?: \(about [^)]+\))? - done: /gm;
const ARRIVED_TASK = /, task ([\w-]+)\)\./;

export type SeatRecordReading = { open: string[]; done: string[]; task: string | undefined };

/** The choices and the task a record names, read from its words alone. */
export function readSeatRecord(record: string): SeatRecordReading {
  return {
    open: [...record.matchAll(OPEN_CHOICE)].map((found) => found[1] as string),
    done: [...record.matchAll(DONE_CHOICE)].map((found) => found[1] as string),
    task: record.match(ARRIVED_TASK)?.[1],
  };
}

export const seatFirstMate: Scenario = () => (request) => {
  if (!request.isFirstmate) return undefined;
  const turn = latestServedTurn(request.body);
  const record = turn?.segments.find(
    (segment) => segment.kind === "wake" && segment.body.startsWith(SEAT_RECORD_OPENING),
  );
  if (!turn || !record) return undefined;
  if (turn.toolResults.length > 0) return { text: SEAT_RECORD_READ };
  const { open, task } = readSeatRecord(record.body);
  if (!task || open.length === 0) return { text: SEAT_RECORD_READ };
  return {
    calls: open.map((what) => ({ name: "steer_crewmate", args: { task_id: task, message: what } })),
  };
};

/** The captain's words the stand-in first mate answers with a decision of its own. */
export const SEAT_DECISION_MARKER = "ask me which paint the stern rail takes";
export const SEAT_DECISION_TITLE = "Choose the stern rail's paint";
export const SEAT_DECISION_CHOICE = "Harbour blue";

/**
 * A first mate decision for the captain to press while a wake-up is held:
 * the press is the captain's own click, which the seat never holds.
 */
export const seatDecision: Scenario = () => (request) => {
  if (!request.isFirstmate || request.hasToolResults) return undefined;
  if (!request.latestUserTail.includes(SEAT_DECISION_MARKER)) return undefined;
  return {
    calls: [
      {
        name: "emit_card",
        args: {
          title: SEAT_DECISION_TITLE,
          body: "<p>Choose the paint for the stern rail. Either is in the locker.</p>",
          actions: [
            { id: "grey", label: "Storm grey" },
            { id: "blue", label: SEAT_DECISION_CHOICE, default: true },
          ],
        },
      },
    ],
  };
};
