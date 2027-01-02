import type { ConsentKind } from "@shared/connector";
import { z } from "zod";
import type { ConnectorHost } from "./connectorTools";
import { FAST_PATH_BUTTONS, fastPathButton } from "./fork_fastPathButton";
import { text } from "./fork_toolParts";
import { ConnectorGrantRefused, lacksToEnd } from "./grants";
import { ToolRefused } from "./toolRefusals";

/**
 * Fork: the tools that act on one task as its record's buttons do
 * (docs/connector.md, "The tools"): `steer_task` and `interrupt_task` reach
 * its crewmate, and `task_button` presses Start, Stop and the rest.
 */

export type TaskButtonsReach = {
  host: Pick<ConnectorHost, "dispatch">;
  /** The task a key names; throws in words when none does. */
  taskOf: (key: string) => Promise<{ id: string }>;
  /** The consents the asking service holds now. */
  grantsOf: (service: string) => readonly ConsentKind[];
};

const task = text(64);

export function crewmateTools(reach: TaskButtonsReach) {
  return [
    {
      name: "steer_task",
      ability: "talk" as const,
      description: "Send words to a running crewmate.",
      input: z.strictObject({ key: task, words: text() }),
      run: async (input: { key: string; words: string }) => {
        const sent = (await reach.host.dispatch("inf:task:steer", [
          (await reach.taskOf(input.key)).id,
          input.words,
        ])) as { ok: boolean; text?: string };
        if (!sent.ok) throw new ToolRefused(sent.text ?? "Refused.");
        return { task: input.key, steered: "yes" };
      },
    },
    {
      name: "interrupt_task",
      ability: "talk" as const,
      description: "Interrupt a crewmate's current turn.",
      input: z.strictObject({ key: task }),
      run: async (input: { key: string }) => {
        const sent = (await reach.host.dispatch("inf:task:interrupt", [
          (await reach.taskOf(input.key)).id,
        ])) as { ok: boolean; text?: string };
        if (!sent.ok) throw new ToolRefused(sent.text ?? "Refused.");
        return { task: input.key, interrupted: "yes" };
      },
    },
  ];
}

export function taskButtonTool(reach: TaskButtonsReach) {
  return {
    name: "task_button",
    ability: "run" as const,
    description:
      "Start, stop, continue, queue, unqueue or drop a task, or put it on the fast path (fast_path) or take it off (leave_fast_path), which starts its waiting heavy runs first. Stop ends started work and needs the stop or the danger grant; drop needs the danger grant. The fast path buttons are off while Settings, Appearance, Fast path buttons is off.",
    input: z.strictObject({
      key: task,
      button: z.enum([
        "start",
        "stop",
        "continue",
        "queue",
        "unqueue",
        "drop",
        ...FAST_PATH_BUTTONS,
      ]),
    }),
    run: async (input: { key: string; button: string }, caller: { service: string }) => {
      if (input.button === "fast_path" || input.button === "leave_fast_path")
        return fastPathButton(reach.host, await reach.taskOf(input.key), input);
      const ops = {
        start: "start-task",
        stop: "stop-task",
        continue: "continue-task",
        drop: "drop-task",
        queue: "queue-task",
        unqueue: "unqueue-task",
      } as const;
      if (input.button === "drop" || input.button === "stop") {
        const grants = reach.grantsOf(caller.service);
        const lacks = lacksToEnd(input.button, (kind) => grants.includes(kind));
        if (lacks)
          throw new ConnectorGrantRefused(
            caller.service,
            [lacks],
            input.key,
            input.button,
            input.button === "stop" ? "Stop task" : "Drop task",
          );
      }
      const id = (await reach.taskOf(input.key)).id;
      const detail = (await reach.host.dispatch("inf:tasks:detail", [id])) as { status: string };
      if (
        (input.button === "stop" && detail.status !== "active") ||
        (input.button === "start" && detail.status === "active")
      )
        return { task: input.key, [input.button]: "already" };
      const done = (await reach.host.dispatch("inf:task:run", [
        id,
        ops[input.button as keyof typeof ops],
        null,
      ])) as { ok: boolean; text?: string };
      if (!done.ok) throw new ToolRefused(done.text ?? "Refused.");
      return { task: input.key, [input.button]: "yes" };
    },
  };
}
