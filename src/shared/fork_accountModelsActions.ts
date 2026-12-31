import { z } from "zod";
import type { ActionLine } from "./actionLine";
import {
  type AccountModelRulesSaved,
  type AccountModelRulesView,
  accountModelRulesViewSchema,
  accountModelsRequestSchema,
  modelOnlyOnRequestSchema,
} from "./fork_accountModels";

/**
 * The rules as the first mate reads them back: each Claude account with what
 * it may run. An answer that is not the rules reads as nothing read: these
 * lines share the Intelligence area's one read, so a throw here would fail
 * every other line of it.
 */
function rulesRead(current: unknown): Record<string, unknown> {
  const read = accountModelRulesViewSchema.safeParse(current);
  if (!read.success) return {};
  const view = read.data;
  return {
    on: view.on,
    accounts: view.accounts.map((account) => ({
      key: account.key,
      label: account.label,
      ...(account.login ? { login: account.login } : {}),
      ...(account.where ? { where: account.where } : {}),
      models: account.models ?? null,
      ...(account.onlyHere.length > 0 ? { onlyHere: account.onlyHere } : {}),
      ...(account.sharedHere.length > 0 ? { sharedHere: account.sharedHere } : {}),
      ...(account.keptOut.length > 0 ? { keptOut: account.keptOut } : {}),
    })),
    only: view.rules.only,
  };
}

const saved = (result: unknown) => result as AccountModelRulesSaved;
/** Another saved rule that still decides the same models, where the save named one. */
const also = (result: unknown) => {
  const words = saved(result).also;
  return words ? { also: words } : {};
};
// i18n-exempt: an Activity line, fork-only words
const andAlso = (value: Record<string, unknown>) => (value.also ? `; ${value.also}` : "");

/** The catalog lines for the account model rules (docs/fork_account-models.md). */
export const accountModelsLines = {
  "allowed-models": {
    area: "intelligence",
    tier: "asked",
    change: "inf:accounts:model-rules:account",
    current: "inf:accounts:model-rules:read",
    value: accountModelsRequestSchema,
    // i18n-exempt: served to the first mate, a model, never shown
    line: 'Set which models one Claude account may run, as {account, models}: account is its id, its name in Settings or its login email; models lists each by id, by family such as "claude-fable-*", by one family word such as "fable", or by name; null lets it run every model it serves again. A hard limit: routing, a named model, a task\'s own account, a move and an admin force all obey it, and running work on a model the account may no longer run lets go at its next turn. For an account on a computer that runs work, also pass its deviceId; each computer\'s sign-in of the same login is its own account, so set each one. Refused while it would forbid the account and model the first mate itself answers on. The current value lists each Claude account with its rule and the models kept from it.',
    toRequest: (v) => [v],
    readValue: rulesRead,
    answers: (result) => ({
      account: saved(result).named,
      runs: saved(result).now,
      ...also(result),
    }),
    trailOf: (_args, result) => ({
      account: saved(result).named,
      runs: saved(result).now,
      ...also(result),
    }),
    // i18n-exempt: an Activity line, fork-only words
    done: (v) => `account ${v.account} runs ${v.runs}${andAlso(v)}`,
  },
  "model-only-on": {
    area: "intelligence",
    tier: "asked",
    change: "inf:accounts:model-rules:only",
    current: "inf:accounts:model-rules:read",
    value: modelOnlyOnRequestSchema,
    // i18n-exempt: served to the first mate, a model, never shown
    line: 'Keep one Claude model to the accounts named, as {model, accounts: [{account, deviceId}]}: no other account may run it, on any computer; null accounts lets every account run it again. model is an id, a family such as "claude-fable-*", one family word such as "fable", or a name; a family also covers its later generations. Each account is its id, its name in Settings or its login email; deviceId is passed only for an account on a computer that runs work. A hard limit, as allowed-models is: while the named accounts are spent or paused, work on the model waits and never starts on another account. Refused while it would forbid the account and model the first mate itself answers on.',
    toRequest: (v) => [v],
    readValue: rulesRead,
    answers: (result) => ({
      model: saved(result).named,
      runsOn: saved(result).now,
      ...also(result),
    }),
    trailOf: (_args, result) => ({
      model: saved(result).named,
      runsOn: saved(result).now,
      ...also(result),
    }),
    // i18n-exempt: an Activity line, fork-only words
    done: (v) => `${v.model} runs on ${v.runsOn}${andAlso(v)}`,
  },
  "model-account-rules": {
    area: "intelligence",
    tier: "asked",
    change: "inf:accounts:model-rules:on",
    current: "inf:accounts:model-rules:read",
    value: z.strictObject({ enabled: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Turn the account model rules (allowed-models, model-only-on) on or off, when asked. Off, the saved rules stay and no pick reads them. On by default.",
    toRequest: (v) => [v.enabled],
    readValue: (current) => ({ enabled: (current as AccountModelRulesView).on }),
    // i18n-exempt: an Activity line, fork-only words
    done: (v) => `account model rules ${v.enabled ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;
