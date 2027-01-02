import { DeviceOutOfReachError } from "../connection/connection";
import type { RuleHold } from "../routing/accountRouter";
import { LOCAL_MACHINE_ID } from "../session/session";
import type { TaskRecord } from "../storage/taskRecords";
import type { CrewCore } from "./crewCore";
import type { TaskRuntime } from "./crewRuntime";
import type { ResumeAccount } from "./crewSupervisorOptions";
import { ModelWaitError } from "./taskMoves";
import { accountLeftOut, boundLeftOut } from "./useOnHold";

/** What a conversation that opens again (`CrewSessions.openResumed`) asks in this fork beside upstream's own steps. */

/** The open under way, or `again` once it ended in a wait for a model, which the caller does not wait for. */
export const orOnceMore = (
  opening: Promise<TaskRuntime>,
  again: () => Promise<TaskRuntime>,
): Promise<TaskRuntime> =>
  opening.catch((caught: unknown) => {
    if (!(caught instanceof ModelWaitError)) throw caught;
    return again();
  });

/**
 * Whether a conversation a crew host of this computer holds goes on there
 * (docs/helper/fork_crew-host.md): one that rests on an account it may no
 * longer use reopens on another, as one held in the app does, unless the host
 * itself asked for it (`adopting`).
 */
export const goesOnThere = (core: CrewCore, record: TaskRecord, adopting: boolean): boolean =>
  adopting || !accountLeftOut(core, record.id, record.accountId ?? undefined);

/** Whether a conversation still open rests on an account it may not use. */
export const restsLeftOut = (core: CrewCore, taskId: string): boolean =>
  boundLeftOut(core, taskId, undefined);

/**
 * Whether an open on this computer that failed surely opened nothing. One
 * asked of a crew host may have opened there when its answer never came.
 */
export const noneHere = (caught: unknown): boolean => !(caught instanceof DeviceOutOfReachError);

/**
 * The Use when hold a waiting reopen says: the one its account pick read for the model it reopens
 * on, or, for an account it kept with no pick, one read now for that same model.
 */
export function reopenHold(
  core: Pick<CrewCore, "options" | "facts">,
  taskId: string,
  attachment: Pick<ResumeAccount, "leftOut" | "held">,
  model: { provider: string; id: string } | undefined,
): RuleHold | undefined {
  if (attachment.leftOut) return attachment.held;
  const machine = core.facts.machineOf(taskId);
  return core.options.accounts?.ruleHold?.(
    taskId,
    machine === LOCAL_MACHINE_ID ? null : machine,
    model,
  );
}
