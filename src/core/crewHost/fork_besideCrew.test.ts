import { afterEach, expect, it } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
  workComputer,
} from "../../../tests/helpers/crewHarness";
import { QUIET_CARD_MS } from "../orchestrator/crewWatch";
import { LOCAL_MACHINE_ID } from "../session/session";
import { besideComputers, besideCrew } from "./fork_besideCrew";
import { type HostedCrew, setHostedCrew } from "./fork_hostedCrew";

/**
 * What the crew does otherwise for a task a crew host holds
 * (docs/helper/fork_crew-host.md), over the real supervisor: no journey of the
 * usual runs has its crew in hosts.
 */

fakeCrewTimersEachTest();
afterEach(() => setHostedCrew(undefined));

it("leaves a held crewmate's turn to its host, and reads it as this computer's everywhere else", async () => {
  let held: string | undefined;
  let ready = false;
  const asked: string[] = [];
  const crew = {
    holds: (task: string) => task === held,
    held: () => (held ? [held] : []),
    ready: () => ready,
    confirm: async (task: string) => {
      asked.push(task);
      // It works on, so the answer ends nothing here.
      return false;
    },
    answerReads: async () => [],
  } as Partial<HostedCrew> as HostedCrew;
  setHostedCrew(crew);
  const machines = workComputer("builder", "Builder", { computers: () => [] });
  besideComputers(crew, machines);
  const crewmate = fakeCrewmate();
  const { supervisor, inbox, ops } = setup(crewmate, { machines });
  besideCrew(crew, supervisor);
  const { taskId } = await supervisor.intake.commission({
    title: "Finish background checks",
    intent: intentOf("finish the background checks"),
  });
  await tick();
  crewmate.emit({ type: "turn_end", taskId });
  crewmate.finishPrompt();
  await tick();
  crewmate.emit({ type: "continuation_started" });
  expect(supervisor.updates.wouldStopHere()).toEqual(["Finish background checks"]);

  // The app started again: its host is not greeted yet.
  held = taskId;
  const quiet = Date.now() + QUIET_CARD_MS;
  expect(supervisor.facts.laneHold(taskId)).toEqual({ kind: "crew-host" });
  supervisor.watch.checkQuietTasks(quiet);
  await tick();
  expect(asked).toEqual([]);

  ready = true;
  expect(supervisor.facts.laneHold(taskId)).toBeUndefined();
  // Its session here runs nothing; only its host can say so, and says it works on.
  supervisor.watch.checkQuietTasks(quiet);
  await tick();
  expect(asked).toEqual([taskId]);
  expect(ops.some((line) => line.includes("may be stuck"))).toBe(true);

  expect(supervisor.updates.wouldStopHere()).toEqual([]);
  expect(supervisor.facts.machineOf(taskId)).toBe(LOCAL_MACHINE_ID);
  await supervisor.disposeAll();
  expect(inbox.allFor(taskId).filter((row) => row.facts?.kind === "turn-resumed")).toEqual([]);
});
