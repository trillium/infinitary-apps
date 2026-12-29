import { expect, it } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";

fakeCrewTimersEachTest();

// FORK-1812: the usage read lists the tasks the window's crew pill counts as working,
// so its `working` and its list never disagree (docs/usage-now.md).
it("lists exactly the crewmates crewCounts counts as working", async () => {
  const crewmate = fakeCrewmate();
  const { supervisor, tasks } = setup(crewmate);
  expect(supervisor.facts.workingTasks()).toEqual([]);
  const { taskId, started } = await supervisor.intake.commission({
    title: "Refactor auth",
    intent: intentOf("refactor the auth middleware; acceptance: tests green"),
  });
  await started;
  await tick();
  expect(supervisor.facts.crewCounts()).toMatchObject({ working: 1, idle: 0 });
  expect(supervisor.facts.workingTasks().map((record) => record.id)).toEqual([taskId]);
  expect(supervisor.facts.workingTasks()[0]?.title).toBe(tasks.get(taskId)?.title);
  crewmate.emit({ type: "turn_end", taskId, usage: { input: 10, output: 2 } });
  crewmate.finishPrompt();
  await tick();
  expect(supervisor.facts.crewCounts()).toMatchObject({ working: 0, idle: 1 });
  expect(supervisor.facts.workingTasks()).toEqual([]);
});
