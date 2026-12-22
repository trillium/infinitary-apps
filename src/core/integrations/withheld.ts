import type { IntegrationCaller } from "./binding";
import type { IntegrationRow } from "./connectionNames";

/** Why a kind kept for a while is not read for a first mate whose conversation deletion cannot reach. */
export function undeletableWords(name: string): string {
  // i18n-exempt: served only to the first mate's model
  return `Not run: the first mate's model keeps its own copy of the conversation, which deleting ${name}'s words cannot reach, so ${name} is not read for the first mate on this model. The captain can choose another model for the first mate in Settings.`;
}

/** Why no integration is reached from a task whose crewmate runs on a model that trains on prompts. */
export function trainingWords(name: string): string {
  // i18n-exempt: served only to the crew's models
  return `Not run: this task runs on a model whose provider may use prompts to train it, which takes development work only, so ${name} is not reached from this task. The first mate can move the task to a model that does not train on prompts.`;
}

/**
 * Who reaches no integration now, and why (docs/integrations.md, "Models
 * that train on prompts" and "Google"): a task whose crewmate runs on a
 * model that trains on prompts reaches none, and a first mate whose
 * conversation deletion cannot reach (`firstmateWhile`) reads no kind kept
 * for a while. Each is read at the moment of the call, the asked-ahead
 * row, the captain's click or the look, so a move between models counts at once.
 */
export class Withheld {
  /** Until named, the first mate's conversation is one deletion reaches. */
  private firstmateUndeletable: () => boolean = () => false;

  constructor(private readonly training: ((taskId: string) => boolean) | undefined) {}

  /** Names how to tell whether the first mate's conversation is kept where deletion cannot reach it. */
  firstmateWhile(undeletable: () => boolean): void {
    this.firstmateUndeletable = undeletable;
  }

  /** Whether a task's crewmate runs on a model that trains on prompts. */
  trains(taskId: string): boolean {
    return this.training?.(taskId) === true;
  }

  /**
   * A kind whose words are kept for a while, and must go when due or when
   * the captain deletes them, never reaches a first mate whose conversation
   * that delete cannot reach. A connection's own fence keeps no days, so it
   * is not withheld.
   */
  fromFirstmate(row: IntegrationRow): boolean {
    return row.binding.kept !== undefined && !row.connection.fence && this.firstmateUndeletable();
  }

  /** The words that refuse `caller` the row, or undefined where it may reach it. */
  from(caller: IntegrationCaller, row: IntegrationRow): ((name: string) => string) | undefined {
    if (caller.kind === "task") return this.trains(caller.taskId) ? trainingWords : undefined;
    return caller.kind === "firstmate" && this.fromFirstmate(row) ? undeletableWords : undefined;
  }
}
