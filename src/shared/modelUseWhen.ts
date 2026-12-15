import { z } from "zod";
import {
  type AccountUseWhen,
  evaluateUseWhen,
  type UseWhenCondition,
  type UseWhenFacts,
  type UseWhenState,
  type UseWhenVerdict,
  useWhenConditionSchema,
  useWhenStateSchema,
} from "./accountUseWhen";

/**
 * Use when on a model row (docs/use-when.md, "On a model"): the rule a model
 * keeps for when routing may place work on it, read beside the models a
 * level holds. It reads the account rules' conditions that mean something
 * for a model: hours and days, at most N agents at once on the model across
 * all its accounts, and nobody here. Shares stay on accounts.
 */

export const MODEL_USE_WHEN_KINDS = ["hours", "agents", "away"] as const;
export type ModelUseWhenKind = (typeof MODEL_USE_WHEN_KINDS)[number];

export const modelConditionSchema = useWhenConditionSchema.refine(
  (condition) => (MODEL_USE_WHEN_KINDS as readonly string[]).includes(condition.k),
  // i18n-exempt: a refusal for a first mate's tool or a script, not a person's screen.
  { message: "A model rule reads hours, agents at once and nobody here only" },
);

export const modelUseWhenSchema = z.strictObject({
  when: z.array(modelConditionSchema).max(MODEL_USE_WHEN_KINDS.length),
});
export type ModelUseWhen = z.infer<typeof modelUseWhenSchema>;

/** Every model's saved rule by its offering key (`provider/id`); an absent key is always allowed. */
export const modelUseWhenMapSchema = z.record(z.string().min(1), modelUseWhenSchema);
export type ModelUseWhenMap = z.infer<typeof modelUseWhenMapSchema>;

/** What a model's rule says now, as a row reads it: an account's `UseWhenState` without a preference. */
export const modelRuleStateSchema = useWhenStateSchema;
export type ModelRuleState = UseWhenState;

/** The rule as the account rules' evaluator reads it: By the rules, conditions all holding. */
export function asAccountRule(rule: ModelUseWhen | undefined): AccountUseWhen | undefined {
  return rule ? { use: "rules", when: rule.when as UseWhenCondition[] } : undefined;
}

/**
 * Whether a model's rule lets routing place work on it now, and which
 * condition skipped it if not. A model has no preference and reads no share,
 * so `evaluateUseWhen` is given neither.
 */
export function evaluateModelRule(
  rule: ModelUseWhen | undefined,
  facts: Pick<UseWhenFacts, "now" | "agents" | "hereNow" | "lastHereAt">,
): UseWhenVerdict {
  return evaluateUseWhen(asAccountRule(rule), { ...facts, kind: "crew", preferred: false });
}
