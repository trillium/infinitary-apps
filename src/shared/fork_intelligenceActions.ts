import type { ActionLine } from "./actionLine";
import { accountModelsLines } from "./fork_accountModelsActions";
import { savedTokenFirstLines } from "./fork_savedTokenFirstActions";

/**
 * Fork: the catalog lines the fork adds under Settings → Intelligence, which
 * `ACTIONS` spreads in one line so a new one adds none there: the saved setup
 * token switch and the account model rules (docs/fork_account-models.md).
 */
export const forkIntelligenceLines = {
  ...savedTokenFirstLines,
  ...accountModelsLines,
} as const satisfies Record<string, ActionLine>;
