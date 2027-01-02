import { z } from "zod";
import { servedProviderOf } from "./quota";
import { SERVED_MODELS_MAX } from "./signIns";

/**
 * Account model rules (fork; docs/fork_account-models.md): the models an
 * account may run, and the accounts that alone may run a model. Both are
 * hard limits: no preference, admin force, named model or move passes them.
 * Kept at the home by account key (`accountKeyOn`), for this computer's
 * accounts and every computer's alike, as Use when is.
 *
 * A model is named by its offering key, `provider/id`. An id may end in `*`
 * to name a family, such as `anthropic-claude/claude-fable-*`, so a rule
 * still holds when the provider serves the family's next generation.
 */

const modelPatternSchema = z
  .string()
  .max(256)
  .regex(/^[^/*]+\/[^*]+\*?$/);
const accountKeySchema = z.string().min(1).max(256);

// A rule lists no more models than one account's served list may carry (`SERVED_MODELS_MAX`),
// and a model is kept to no more accounts than one computer's report may list (64, `served`).
export const accountModelsListSchema = z.array(modelPatternSchema).min(1).max(SERVED_MODELS_MAX);
export const modelOnlyOnListSchema = z.array(accountKeySchema).min(1).max(64);

export const accountModelRulesSchema = z.strictObject({
  /** By account key: the models the account may run. Absent, every model it serves. */
  accounts: z.record(accountKeySchema, accountModelsListSchema),
  /** By model: the account keys that alone may run it. Absent, every account. */
  only: z.record(modelPatternSchema, modelOnlyOnListSchema),
});
export type AccountModelRules = z.infer<typeof accountModelRulesSchema>;

export const NO_ACCOUNT_MODEL_RULES: AccountModelRules = Object.freeze({
  accounts: Object.freeze({}),
  only: Object.freeze({}),
}) as AccountModelRules;

type ModelRef = { provider: string; id: string };

/** A rule's model as saved: its provider by the id routing serves it under, then its id or family. */
export function modelPattern(provider: string, id: string): string {
  return `${servedProviderOf(provider)}/${id}`;
}

/** Whether a saved model names this one: the same provider, and its id whole or as the family's start. */
export function patternNames(pattern: string, model: ModelRef): boolean {
  const slash = pattern.indexOf("/");
  if (slash <= 0) return false;
  if (pattern.slice(0, slash) !== servedProviderOf(model.provider)) return false;
  const id = pattern.slice(slash + 1);
  return id.endsWith("*") ? model.id.startsWith(id.slice(0, -1)) : model.id === id;
}

/**
 * Why an account may not run a model: `account`, its own list leaves the
 * model out, or `model`, the model is kept to other accounts (`on`).
 */
export type ModelRuleVerdict =
  | { ok: true }
  | { ok: false; by: "account"; models: readonly string[] }
  | { ok: false; by: "model"; model: string; on: readonly string[] };

/**
 * Whether the account `accountKey` names may run `model`: its own list, when
 * it has one, names the model, and every saved model that names this one
 * (the model itself and any family holding it) lists the account.
 */
export function accountMayRun(
  rules: AccountModelRules,
  accountKey: string,
  model: ModelRef,
): ModelRuleVerdict {
  const own = rules.accounts[accountKey];
  if (own && !own.some((pattern) => patternNames(pattern, model)))
    return { ok: false, by: "account", models: own };
  for (const [pattern, on] of Object.entries(rules.only))
    if (patternNames(pattern, model) && !on.includes(accountKey))
      return { ok: false, by: "model", model: pattern, on };
  return { ok: true };
}

/** Whether any rule could keep `accountKey` from a model: it has a list, or some model is kept to accounts. */
export function accountIsLimited(rules: AccountModelRules, accountKey: string): boolean {
  return rules.accounts[accountKey] !== undefined || Object.keys(rules.only).length > 0;
}

/** Whether a saved model is one of the provider that serves `model`. */
export function patternServes(pattern: string, model: ModelRef): boolean {
  return pattern.slice(0, pattern.indexOf("/")) === servedProviderOf(model.provider);
}

/** Whether two saved models can name one model: the same one, or a family that holds the other. */
export function patternsOverlap(one: string, other: string): boolean {
  const stem = (pattern: string) => (pattern.endsWith("*") ? pattern.slice(0, -1) : pattern);
  if (one.endsWith("*") && other.endsWith("*")) {
    return stem(one).startsWith(stem(other)) || stem(other).startsWith(stem(one));
  }
  if (one.endsWith("*")) return other.startsWith(stem(one));
  return other.endsWith("*") ? one.startsWith(stem(other)) : one === other;
}

/** A saved model without its provider, as a sentence names it: `claude-fable-*`. */
export function patternId(pattern: string): string {
  return pattern.slice(pattern.indexOf("/") + 1);
}

/**
 * A routing record's reason for an account a rule passed over, read by the
 * first mate's model and never shown as is.
 */
export function modelRuleReason(verdict: Exclude<ModelRuleVerdict, { ok: true }>): string {
  // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
  return verdict.by === "account"
    ? `its models rule lists only ${verdict.models.map(patternId).join(", ")}`
    : `${patternId(verdict.model)} is kept to ${verdict.on.length === 1 ? "another account" : "other accounts"}`;
}

/** The rules as a pick's state reads them, so a waiting task tries again once a rule changes. */
export function rulesKey(rules: AccountModelRules): string {
  const sorted = (record: Record<string, string[]>) =>
    Object.keys(record)
      .sort()
      .map((key) => [key, [...(record[key] ?? [])].sort()]);
  return JSON.stringify([sorted(rules.accounts), sorted(rules.only)]);
}

/** The request the first mate's `allowed-models` action sends. */
export const accountModelsRequestSchema = z.strictObject({
  /** The account: its id, its name in Settings or its login email. */
  account: z.string().min(1).max(256),
  /** The models it may run, each an id, a family (`claude-fable-*`) or a name; null is every model. */
  models: z.array(z.string().min(1).max(256)).min(1).max(SERVED_MODELS_MAX).nullable(),
  /** The computer that runs work whose account this is; absent, this computer's own. */
  deviceId: z.string().min(1).max(64).optional(),
});
export type AccountModelsRequest = z.infer<typeof accountModelsRequestSchema>;

/** The request the first mate's `model-only-on` action sends. */
export const modelOnlyOnRequestSchema = z.strictObject({
  /** The model: its id, a family (`claude-fable-*`), its `provider/id` key or its name. */
  model: z.string().min(1).max(256),
  /** The accounts that alone may run it; null lets every account run it again. */
  accounts: z
    .array(
      z.strictObject({
        account: z.string().min(1).max(256),
        deviceId: z.string().min(1).max(64).optional(),
      }),
    )
    .min(1)
    .max(64)
    .nullable(),
});
export type ModelOnlyOnRequest = z.infer<typeof modelOnlyOnRequestSchema>;

/** One account's rule as the read answers it, named for a person. */
const accountModelsRowSchema = z.strictObject({
  /** The account's key at the home (`accountKeyOn`). */
  key: z.string(),
  label: z.string(),
  /** The account's login, where its client says one. */
  login: z.string().optional(),
  /** Where a computer's account is, in words; absent for this computer's own. */
  where: z.string().optional(),
  /** The models it may run, as saved; absent, every model it serves. */
  models: z.array(z.string()).optional(),
  /** The models kept to accounts that this one alone runs, as saved: no other account named for one has a list that lets it run it. */
  onlyHere: z.array(z.string()),
  /** The models kept to accounts that this one and others named for it run, as saved. */
  sharedHere: z.array(z.string()),
  /** The models it serves that the rules keep from it now. */
  keptOut: z.array(z.string()),
});

export const accountModelRulesViewSchema = z.strictObject({
  /** Whether the rules apply (the feature's switch); off, the saved rules stay and nothing reads them. */
  on: z.boolean(),
  rules: accountModelRulesSchema,
  accounts: z.array(accountModelsRowSchema),
  /**
   * The first mate's seat, while the saved rules would keep its account from
   * its model: both as a person names them. The switch is refused on while
   * it stands, and a window says so in its own words.
   */
  seatKept: z.strictObject({ account: z.string(), model: z.string() }).optional(),
});
export type AccountModelRulesView = z.infer<typeof accountModelRulesViewSchema>;
export type AccountModelsRow = z.infer<typeof accountModelsRowSchema>;

/** What a rule's save answers: the view after it, and what the line in Activity names. */
export const accountModelRulesSavedSchema = z.strictObject({
  view: accountModelRulesViewSchema,
  /** The account or model the change was for, as a person names it. */
  named: z.string(),
  /** What it is set to now, in a few words. */
  now: z.string(),
  /** Another saved rule that still decides the same models, in a few words; absent when none does. */
  also: z.string().optional(),
});
export type AccountModelRulesSaved = z.infer<typeof accountModelRulesSavedSchema>;

/**
 * What an account's model rules leave it, in the four lines Settings draws
 * and a panel reads (`claude.rules`), each a list of models as a line says
 * them; a list with no model is empty. "Never runs" is for an account with
 * no list of its own: one with a list runs only what it names.
 */
export function accountModelLines(row: AccountModelsRow) {
  return {
    runsOnly: row.models?.map(patternId) ?? [],
    onlyAccountThatRuns: row.onlyHere.map(patternId),
    oneOfTheAccountsThatRun: row.sharedHere.map(patternId),
    neverRuns: row.models ? [] : row.keptOut,
  };
}
