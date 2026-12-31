import { PROVIDER_FAILED_RETRY_LINE } from "../../../src/core/orchestrator/wakes";
import type { Scenario } from "../mockProvider";

/**
 * Work under the account model rules (docs/fork_account-models.md). Each
 * marked crewmate reports once, and answers the captain's next word for it
 * with a second report, on whichever account its conversation runs on. A
 * conversation that reopened on another account already holds that word, so
 * its retry carries the short retry line in its place (docs/inbox.md, "The
 * honest retry").
 */
export const ACCOUNT_MODELS_MARKER = "coil the mooring lines";
export const ACCOUNT_MODELS_STEER = "and stow the fenders too";
export const ACCOUNT_MODELS_FIRST_REPORT = "The mooring lines are coiled.";
export const ACCOUNT_MODELS_SECOND_REPORT = "The fenders are stowed too.";

export function accountModels(): Scenario {
  return () =>
    ({ body, isFirstmate, hasToolResults, latestUserTail }) => {
      if (isFirstmate || !body.includes(ACCOUNT_MODELS_MARKER)) return undefined;
      if (hasToolResults) return { text: "done" };
      const steered =
        latestUserTail.includes(ACCOUNT_MODELS_STEER) ||
        (latestUserTail.includes(PROVIDER_FAILED_RETRY_LINE) &&
          body.includes(ACCOUNT_MODELS_STEER));
      return {
        calls: [
          {
            name: "report",
            args: { text: steered ? ACCOUNT_MODELS_SECOND_REPORT : ACCOUNT_MODELS_FIRST_REPORT },
          },
        ],
      };
    };
}
