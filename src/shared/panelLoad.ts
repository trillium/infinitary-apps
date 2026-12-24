import type { ComputerLoadReading } from "./load";
import type { PanelComputerLoad } from "./personal/contracts";

/**
 * A computer's line as a panel reads it: each run's task, state, place, priority,
 * demand, reason (`disk` when the disk holds it), wait and run time. Run ids, process counts, free room and disk
 * figures stay out. No line from the computer is unknown, never an empty one.
 */
export function panelComputerLoad(load: ComputerLoadReading | undefined): PanelComputerLoad {
  if (!load) return { status: "unknown" };
  return {
    status: load.status,
    runs: load.runs.map((run) => ({
      taskId: run.taskId,
      state: run.state,
      ahead: run.ahead,
      ...(run.priority === undefined ? {} : { priority: run.priority }),
      demand: { cpu: run.demand.cpu, memoryBytes: run.demand.memoryBytes },
      ...(run.diskFreeBytes !== undefined
        ? { reason: "disk" as const }
        : run.reason === undefined
          ? {}
          : { reason: run.reason }),
      ...(run.ageMs === undefined ? {} : { ageMs: run.ageMs }),
      ...(run.runningMs === undefined ? {} : { runningMs: run.runningMs }),
    })),
  };
}
