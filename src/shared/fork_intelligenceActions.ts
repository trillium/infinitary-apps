import type { ActionLine } from "./actionLine";
import { accountModelsLines } from "./fork_accountModelsActions";
import { savedTokenFirstLines } from "./fork_savedTokenFirstActions";
import { useAnywayLines } from "./fork_useAnywayActions";

/**
 * Fork: the catalog lines the fork adds under Settings → Intelligence, which
 * `ACTIONS` spreads in one line so a new one adds none there: the saved setup
 * token switch, the account model rules (docs/fork_account-models.md) and the
 * Use anyway switch (docs/use-when.md).
 */
export const forkIntelligenceLines = {
  ...savedTokenFirstLines,
  ...accountModelsLines,
  ...useAnywayLines,
} as const satisfies Record<string, ActionLine>;
