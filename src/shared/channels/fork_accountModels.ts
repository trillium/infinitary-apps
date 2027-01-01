import { z } from "zod";
import {
  accountModelRulesSavedSchema,
  accountModelRulesViewSchema,
  accountModelsRequestSchema,
  modelOnlyOnRequestSchema,
} from "../fork_accountModels";
import { panelAccountRulesSchema } from "../fork_accountRules";

/**
 * Fork: the account model rules (docs/fork_account-models.md): the models an
 * account may run and the accounts a model is kept to, kept at the home by
 * account key. `signInsChannels` spreads these beside the fork's other
 * account channels, so a new one adds no line there.
 */
export const accountModelChannels = {
  // Every Claude account's rule, the models kept to accounts, and the feature's switch.
  "inf:accounts:model-rules:read": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: accountModelRulesViewSchema,
  },
  // What a panel declaring `claude.rules` reads: each account's rules, never its login, id or key.
  "inf:models:rules:panel": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: panelAccountRulesSchema,
  },
  // The models one account may run; null models is every model it serves.
  "inf:accounts:model-rules:account": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([accountModelsRequestSchema]),
    response: accountModelRulesSavedSchema,
  },
  // The accounts that alone may run one model; null accounts is any account.
  "inf:accounts:model-rules:only": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([modelOnlyOnRequestSchema]),
    response: accountModelRulesSavedSchema,
  },
  // Whether the rules apply; off, the saved rules stay and nothing reads them.
  "inf:accounts:model-rules:on": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: accountModelRulesViewSchema,
  },
} as const;
