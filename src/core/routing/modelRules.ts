import type { UseWhenVerdict } from "@shared/accountUseWhen";
import { namesOffering, offeringKey } from "@shared/modelSlots";
import {
  evaluateModelRule,
  type ModelRuleState,
  type ModelUseWhen,
  type ModelUseWhenMap,
} from "@shared/modelUseWhen";
import type { ProjectTasks } from "./taskProjects";

/**
 * Use when as a model keeps it (docs/use-when.md, "On a model"): the saved
 * rules are read from the settings at every pick, by offering key, so a
 * change takes hold at the next start, review or move with no restart.
 */
export type ModelRuleSource = {
  rules(): ModelUseWhenMap;
  tasks: Pick<ProjectTasks, "listActive">;
  hereNow(): boolean;
  lastHereAt(): number | undefined;
  now(): number;
  /** Whether the captain set the model to Try first, which passes over its rule. */
  pinned?(model: { provider: string; id: string }): boolean;
};

type ModelRef = { provider: string; id: string };

export class ModelRules {
  constructor(private readonly source: ModelRuleSource) {}

  /** The rule a model keeps, if it keeps one. */
  ruleOf(model: ModelRef): ModelUseWhen | undefined {
    return this.source.rules()[offeringKey(model)];
  }

  /**
   * How many agents work on the model now, across all its accounts and every
   * computer, from the task record: a task keeps its slot from its start
   * until it finishes or waits on the captain, idle between turns included.
   * `exceptTaskId` is the task the pick is for, which never counts itself.
   */
  agentsOn(model: ModelRef, exceptTaskId?: string): number {
    return this.source.tasks.listActive().filter((task) => {
      if (task.id === exceptTaskId || task.delivery?.captainWait || !task.model) return false;
      return namesOffering(task.model, model);
    }).length;
  }

  /** Whether the model's rule lets routing place work on it now, and which condition skipped it if not. */
  verdict(model: ModelRef, taskId?: string): UseWhenVerdict {
    const rule = this.ruleOf(model);
    if (!rule) return { ok: true };
    const lastHereAt = this.source.lastHereAt();
    return evaluateModelRule(rule, {
      now: new Date(this.source.now()),
      agents: this.agentsOn(model, taskId),
      hereNow: this.source.hereNow(),
      ...(lastHereAt !== undefined ? { lastHereAt } : {}),
    });
  }

  /**
   * Whether the model's rule, apart from its cap, no longer lets a task that
   * already runs on it keep it (docs/use-when.md, "On a model"): a running
   * task keeps its slot, so the agent cap never moves it, but its hours and
   * nobody-here conditions do at its next turn or reopen. A model set to Try
   * first passes over its rule.
   */
  stopsRunning(model: ModelRef): boolean {
    if (this.source.pinned?.(model)) return false;
    const rule = this.ruleOf(model);
    if (!rule) return false;
    const lastHereAt = this.source.lastHereAt();
    return !evaluateModelRule(rule, {
      now: new Date(this.source.now()),
      agents: 0,
      hereNow: this.source.hereNow(),
      ...(lastHereAt !== undefined ? { lastHereAt } : {}),
    }).ok;
  }

  /** What a row says of the model now: its verdict and the agents working on it. */
  state(model: ModelRef): ModelRuleState {
    // A model set to Try first runs whatever its rule says, as routing reads it.
    if (this.source.pinned?.(model)) {
      return { ok: true, agents: this.agentsOn(model), preferred: true };
    }
    const verdict = this.verdict(model);
    return {
      ok: verdict.ok,
      ...(verdict.ok
        ? {}
        : {
            by: verdict.by,
            ...(verdict.until !== undefined ? { until: verdict.until } : {}),
          }),
      agents: this.agentsOn(model),
      preferred: false,
    };
  }
}
