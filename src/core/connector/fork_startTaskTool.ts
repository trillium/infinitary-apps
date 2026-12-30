import { z } from "zod";
import type { LaunchTaskAnswer, LaunchTaskAsk } from "../orchestrator/fork_launchTask";
import { ToolRefused } from "./toolRefusals";

/**
 * The `start_task` tool (fork; docs/connector.md, "Starting a task"):
 * "launch this task on that account on that computer" for a task already
 * filed. It names all three, and the crew pins the task to that account of
 * that computer and starts it, by the pieces the first mate's own
 * `update_task` with `account`, `runs_on` and `start_now` uses
 * (`launchTaskOn`, docs/helper/fork_task-own-account.md). A refusal changes
 * nothing, starts nothing and never chooses another account or computer.
 */

export type StartTaskDeps = {
  /** The task a key names; throws in words when none does. */
  taskOf: (key: string) => Promise<{ id: string }>;
  /** Pins and starts it, or says why not; throws where no crew runs. */
  launch: (ask: LaunchTaskAsk) => Promise<LaunchTaskAnswer>;
};

export type StartTaskAsked = { task: string; account: string; computer: string; model?: string };

const name = z.string().trim().min(1).max(200);

export function startTaskTool(deps: StartTaskDeps) {
  return {
    name: "start_task",
    ability: "run" as const,
    description:
      "Start a task that has not started yet on one named account of one named computer: launch this task on that account on that computer. All three are named. A paused, signed-out, withheld or rule-skipped account, one lacking the task's model, and an unknown computer, one out of reach or one that takes no new work are refused with what passes; nothing changes and no other account or computer is ever chosen. Started work keeps its computer and account and is refused. Answers { task, start, account, computer }: start is yes, already when the task already runs there, which starts nothing again, or waiting when the named model's allowance is spent, so it starts there by itself at the reset. The task then stays on that account and waits while it cannot serve. Name model too only when the captain named the model or its allowance (\"account 2's Fable week on the Ultra\"): the task then runs on that one model and no other for as long as it lives, and the answer carries lane: { account, computer, model, buckets, unknown, waits }. usage_lanes lists what can be named. For work not filed yet use new_task with account and computer; to start a task wherever it fits use task_button start.",
    input: z.strictObject({
      task: z.string().trim().min(1).max(64).describe("The task's key, as tasks lists it"),
      account: name.describe(
        "The account on that computer, by its login email, its name in Settings or its id",
      ),
      computer: name.describe(
        "The computer, by its name or id, or this-mac for the first mate's own",
      ),
      model: name
        .optional()
        .describe('The one model it runs on, by its id or by plain words such as "Fable week"'),
    }),
    run: async (input: StartTaskAsked) => {
      const { id } = await deps.taskOf(input.task);
      const answer = await deps.launch({
        taskId: id,
        account: input.account,
        computer: input.computer,
        ...(input.model !== undefined ? { model: input.model } : {}),
      });
      if (!answer.ok) throw new ToolRefused(answer.refused);
      return {
        task: input.task,
        start: answer.start,
        account: answer.account,
        computer: answer.computer,
        said: answer.text,
        ...(answer.lane ? { lane: answer.lane } : {}),
      };
    },
  };
}
