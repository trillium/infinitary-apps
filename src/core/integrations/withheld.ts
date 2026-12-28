import type { IntegrationCaller } from "./binding";

/** Why no integration is reached from a task whose crewmate runs on a model that trains on prompts. */
export function trainingWords(name: string): string {
  // i18n-exempt: served only to the crew's models
  return `Not run: this task runs on a model whose provider may use prompts to train it, which takes development work only, so ${name} is not reached from this task. The first mate can move the task to a model that does not train on prompts.`;
}

/**
 * Who reaches no integration now, and why (docs/integrations.md, "Models
 * that train on prompts"): a task whose crewmate runs on a model that trains
 * on prompts reaches none. It is read at the moment of the call, the
 * asked-ahead row, the captain's click or the look, so a move between models
 * counts at once.
 */
export class Withheld {
  constructor(private readonly training: ((taskId: string) => boolean) | undefined) {}

  /** Whether a task's crewmate runs on a model that trains on prompts. */
  trains(taskId: string): boolean {
    return this.training?.(taskId) === true;
  }

  /** The words that refuse `caller` every integration, or undefined where it may reach them. */
  from(caller: IntegrationCaller): ((name: string) => string) | undefined {
    return caller.kind === "task" && this.trains(caller.taskId) ? trainingWords : undefined;
  }
}
