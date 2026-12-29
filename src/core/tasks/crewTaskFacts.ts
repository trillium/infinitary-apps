import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import type { ComputerLoads } from "../placed/computerLoads";
import type { LateTaskFacts } from "./homeTaskProtocol";

/**
 * The task facts the crew answers, once the supervisor exists: where each
 * task runs and moves, when its running turn began, its runs in its
 * computer's heavy-run line, and the restored card stack.
 */
export function attachCrewTaskFacts(
  late: LateTaskFacts,
  supervisor: CrewSupervisor,
  computerLoads: Pick<ComputerLoads, "read">,
): void {
  late.runsOn = (record) => supervisor.placement.runsOnFact(record);
  late.place = (record) => supervisor.placement.taskPlace(record);
  late.computerMove = (record) => ({
    ...supervisor.moves.computerMoveFacts(record),
    ...supervisor.moves.modelSwitchFacts(record),
  });
  late.turnStartedAt = (record) => supervisor.facts.turnStartedAt(record.id);
  late.loadRuns = (record) => {
    const reading = computerLoads.read(record.deviceId ?? null);
    return reading?.status === "fresh"
      ? reading.runs.filter((run) => run.taskId === record.id)
      : [];
  };
}
