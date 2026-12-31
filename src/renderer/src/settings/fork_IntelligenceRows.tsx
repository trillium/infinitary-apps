import { ForkAccountModelRulesRow } from "./fork_AccountModelRules";
import { ForkSavedTokenFirstRow } from "./fork_SavedTokenFirstRow";

/**
 * The rows the fork adds to Settings, Intelligence, which the tab draws in
 * one line so a new row adds none there: the saved setup token switch and
 * the account model rules.
 */
export function ForkIntelligenceRows() {
  return (
    <>
      <ForkSavedTokenFirstRow />
      <ForkAccountModelRulesRow />
    </>
  );
}
