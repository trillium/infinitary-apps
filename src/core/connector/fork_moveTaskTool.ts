import { z } from "zod";
import type { MoveTaskAnswer, MoveTaskAsk } from "../orchestrator/fork_moveStartedTask";
import { assertMayForce, type NewTaskDeps } from "./newTaskTool";
import { ToolRefused } from "./toolRefusals";

/**
 * The `move_task` tool (fork; docs/connector.md, "Moving a started task"):
 * "move this started task onto that account, and that model, of its
 * computer", which `start_task` refuses. The crew checks the account as a
 * launch does, asks the task onto it and runs the engine's own move
 * (`moveStartedTaskOn`), so its answer says whether the crewmate is working
 * again. A refusal changes nothing and never chooses another account.
 */

export type MoveTaskDeps = {
  /** The task a key names; throws in words when none does. */
  taskOf: (key: string) => Promise<{ id: string }>;
  /** Moves it, or says why not; throws where no crew runs. */
  move: (ask: MoveTaskAsk) => Promise<MoveTaskAnswer>;
  mayForce?: NewTaskDeps["mayForce"];
};

export type MoveTaskAsked = {
  task: string;
  account: string;
  computer: string;
  model?: string;
  admin_force?: boolean;
  words?: string;
};

const name = z.string().trim().min(1).max(200);

export function moveTaskTool(deps: MoveTaskDeps) {
  return {
    name: "move_task",
    ability: "run" as const,
    description:
      'Move a task that has started onto one named account of the computer it runs on, and reopen it there: move this task to that account, and that model. Name task, account and computer; name model too to change the model it runs on and pin it to that one model ("account one with Fable on the Ultra"), else it keeps its model. The account is checked as a launch checks it: a paused, signed-out, withheld or rule-skipped account, one lacking the model, one whose allowance is spent, and any computer but the one the task runs on are refused with what passes; nothing changes and no other account or model is ever chosen. Answers { task, moved, agent, account, computer, model }: moved is yes, already when it already runs there, or after_turn when its crewmate is mid-turn, so the move runs when that turn ends; agent says whether its crewmate actually started, working while a turn runs, idle when its conversation is open and nothing waits on its lane, or held with held_by naming what holds its lane. The task then stays on that account. Set admin_force only when the captain asked for this move to go past the account\'s gates: its pause, Use on and every Use when rule, agent caps included. It takes computer this-mac, model and words, changes no setting, holds for this task alone, and is refused to a program the captain did not give it to. For a task not started use start_task; usage_lanes lists what can be named.',
    input: z.strictObject({
      task: z.string().trim().min(1).max(64).describe("The task's key, as tasks lists it"),
      account: name.describe(
        "The account on that computer, by its login email, its name in Settings or its id",
      ),
      computer: name.describe(
        "The computer the task runs on, by its name or id, or this-mac for the first mate's own",
      ),
      model: name
        .optional()
        .describe(
          'The one model it runs on from here, by its id or by plain words such as "Fable"',
        ),
      admin_force: z
        .boolean()
        .optional()
        .describe(
          "True to go past the account's pause, Use on and Use when for this task, only on the captain's say; needs model and words",
        ),
      words: z
        .string()
        .trim()
        .min(1)
        .max(20_000)
        .optional()
        .describe("The captain's own words that asked for it, verbatim; needed with admin_force"),
    }),
    run: async (input: MoveTaskAsked, caller: { service: string }) => {
      if (input.admin_force) assertMayForce(deps.mayForce, caller.service, input, "moved");
      const { id } = await deps.taskOf(input.task);
      const answer = await deps.move({
        taskId: id,
        account: input.account,
        computer: input.computer,
        ...(input.model !== undefined ? { model: input.model } : {}),
        ...(input.admin_force
          ? { adminForce: { program: caller.service, words: input.words ?? "" } }
          : {}),
      });
      if (!answer.ok) throw new ToolRefused(answer.refused);
      return {
        task: input.task,
        moved: answer.move,
        agent: answer.agent,
        ...(answer.held_by ? { held_by: answer.held_by } : {}),
        account: answer.account,
        computer: answer.computer,
        ...(answer.model ? { model: answer.model } : {}),
        said: answer.text,
        ...(answer.forced ? { admin_force: true } : {}),
        ...(answer.lane ? { lane: answer.lane } : {}),
      };
    },
  };
}
