import type { CrewCore } from "../orchestrator/crewCore";
import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import type { CrewMachines } from "../placed/crewMachines";
import { LOCAL_MACHINE_ID } from "../session/session";
import { awaitsHost, CREW_HOST, type HostedCrew, heldBeside } from "./fork_hostedCrew";

/**
 * What the crew does otherwise for a task a crew host holds
 * (docs/helper/fork_crew-host.md), put around the crew's own methods from
 * outside as the app makes them. Only a run that asked for hosts gets here, so
 * in every other one each method is its own.
 */
export function besideCrew(crew: HostedCrew, supervisor: CrewSupervisor): void {
  const { facts, turns, watch, updates, moves, sessions } = supervisor;

  /** The held tasks a step reads as another computer's while it runs; of every other step none is. */
  let there: ((task: string) => boolean) | undefined;
  const machineOf = facts.machineOf.bind(facts);
  facts.machineOf = (task) => {
    const machine = machineOf(task);
    return machine === LOCAL_MACHINE_ID && there?.(task) && crew.holds(task) ? CREW_HOST : machine;
  };
  const readThere = <R>(which: (task: string) => boolean, step: () => R): R => {
    const before = there;
    there = which;
    try {
      return step();
    } finally {
      there = before;
    }
  };
  const every = () => true;
  const only = (task: string) => (each: string) => each === task;

  // Whether its turn still runs is asked of its host, and one in no reach is not called stuck.
  const confirmTurn = turns.confirmTurn.bind(turns);
  turns.confirmTurn = (task, answered) =>
    readThere(only(task.id), () => confirmTurn(task, answered));
  const checkQuietTasks = watch.checkQuietTasks.bind(watch);
  watch.checkQuietTasks = (now) => readThere(every, () => checkQuietTasks(now));
  // What one delivery takes crosses to its host in one frame.
  const deliverableRows = facts.deliverableRows.bind(facts);
  facts.deliverableRows = (task, now, through) =>
    readThere(only(task), () => deliverableRows(task, now, through));
  // Its host runs it on while the app is replaced, or quits.
  const heldForUpdate = updates.heldForUpdate.bind(updates);
  updates.heldForUpdate = (task) => readThere(only(task), () => heldForUpdate(task));
  const wouldStopHere = updates.wouldStopHere.bind(updates);
  updates.wouldStopHere = () => readThere(every, wouldStopHere);
  const disposeAll = supervisor.disposeAll.bind(supervisor);
  supervisor.disposeAll = () => readThere(every, disposeAll);

  // Nothing is handed to it before its host is greeted and all it told is taken here.
  const laneHold = facts.laneHold.bind(facts);
  facts.laneHold = (task) => {
    const hold = laneHold(task);
    const waits = awaitsHost(task) && (!hold || hold.kind === "out-of-reach");
    return waits ? { kind: "crew-host" } : hold;
  };

  // A conversation that took no words stays refused in its host, as on another computer.
  const refuseOpened = moves.refuseOpened.bind(moves);
  moves.refuseOpened = (task, machine) =>
    machine === LOCAL_MACHINE_ID ? crew.refuse(task, true) : refuseOpened(task, machine);

  // Its files are its host's to write until that host lets the conversation go.
  const conversationHeld = sessions.conversationHeld.bind(sessions);
  sessions.conversationHeld = (task) => conversationHeld(task) || crew.holds(task);
  const releaseConversation = sessions.releaseConversation.bind(sessions);
  sessions.releaseConversation = async (task) =>
    (await releaseConversation(task)) && (await crew.letGo(task));
}

/** Whether the task runs on this computer with its conversation in a crew host. */
export const heldHere = ({ facts }: Pick<CrewCore, "facts">, task: string): boolean =>
  facts.machineOf(task) === LOCAL_MACHINE_ID && heldBeside(task);

/** What the crew asks of a task's computer, answered by its crew host for a task held in one. */
export function besideComputers(crew: HostedCrew, machines: CrewMachines): void {
  const ready = machines.ready.bind(machines);
  machines.ready = (machine, task) =>
    machine === CREW_HOST ? crew.ready(task) : ready(machine, task);
  // A crew host of this computer opens again only what it holds.
  const reattachOnly = machines.reattachOnly?.bind(machines);
  machines.reattachOnly = (machine) =>
    machine === LOCAL_MACHINE_ID || reattachOnly?.(machine) === true;
  const confirm = machines.confirm?.bind(machines);
  machines.confirm = async (task) =>
    crew.holds(task) ? crew.confirm(task) : ((await confirm?.(task)) ?? false);
  const answerReads = machines.answerReads?.bind(machines);
  machines.answerReads = async (task) =>
    crew.holds(task) ? crew.answerReads(task) : ((await answerReads?.(task)) ?? []);
  const refusedHeld = machines.refusedHeld?.bind(machines);
  machines.refusedHeld = (task) => crew.refused(task) || refusedHeld?.(task) === true;
  const refuseHeld = machines.refuseHeld?.bind(machines);
  machines.refuseHeld = (task, refused) => {
    if (!refused) crew.refuse(task, false);
    refuseHeld?.(task, refused);
  };
}
