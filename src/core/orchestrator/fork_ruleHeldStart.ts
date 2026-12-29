import {
  type RuleHeldAccount,
  ruleHeldSentence,
  type UseAnywayOffer,
} from "@shared/fork_useAnyway";

/**
 * A start that found no account because the one with room is held by its Use
 * when rule alone (docs/use-when.md, "Use anyway"): its words name the
 * account, its room and the rule, in place of saying that no account can
 * serve the model, and its offer is what the task's could-not-start line
 * carries for the captain's one click. No offer while the captain switched
 * Use anyway off.
 */
export class RuleHeldStart extends Error {
  constructor(
    readonly held: RuleHeldAccount,
    readonly offer: UseAnywayOffer | undefined,
  ) {
    // i18n-exempt: a start's failure, served to the first mate's model and kept as the reason
    super(`${ruleHeldSentence(held)} No other account that serves this model can take it now.`);
  }
}

/** The offer a failed start carries, whether thrown as it is or carried as a `StartFailure`'s cause. */
export function ruleHeldOfferOf(caught: unknown): UseAnywayOffer | undefined {
  if (caught instanceof RuleHeldStart) return caught.offer;
  const cause = caught instanceof Error ? caught.cause : undefined;
  return cause instanceof RuleHeldStart ? cause.offer : undefined;
}
