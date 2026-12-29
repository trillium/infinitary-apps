import type { CardAction } from "@shared/cards";
import {
  anywayArg,
  anywayLabel,
  type RuleHeldAccount,
  ruleHeldSentence,
} from "@shared/fork_useAnyway";
import * as m from "@shared/i18n/messages.generated";
import { clockTime } from "@shared/quota";

/**
 * The first mate's spent-allowance card when a sibling with room is held by
 * its Use when rule alone (docs/use-when.md, "Use anyway"): what it says and
 * the one click it offers. The seat and the card builder hook in here, so
 * their upstream files carry only the call.
 */

/** The sibling the card offers to use anyway, and the reset its rule is set aside until. */
export type UseAnywayCardOffer = { accountId: string; until: number };

/**
 * The card's words: the seat's own spent account, the sibling's room and the
 * rule holding it, that the captain's messages are kept, the reading's check,
 * and what happens next - the click when it is offered, else the move to
 * another provider the card asks, else the wait.
 */
export function ruleHeldPauseBody(input: {
  spent: string;
  held: RuleHeldAccount;
  /** What the allowance check and saved resets said, each with its leading space. */
  checked: string;
  offered: boolean;
  credits?: string;
  moveTo?: string;
}): string {
  const { held } = input;
  const next = input.offered
    ? m.cardUseAnywayNext({ time: clockTime(held.until), account: held.label })
    : input.moveTo
      ? m.cardModelCreditsMove({ model: input.moveTo })
      : m.cardUseAnywayWait({ account: held.label });
  return [
    input.spent,
    ruleHeldSentence(held),
    input.credits,
    `${m.cardUseAnywayKept()}${input.checked}`,
    next,
  ]
    .filter(Boolean)
    .join(" ");
}

/** The card's Use anyway button, its default: the seat tells it from Recheck by its argument. */
export function anywayAction(offer: UseAnywayCardOffer): CardAction {
  return {
    id: "use-anyway",
    label: anywayLabel(offer.until),
    variant: "primary",
    default: true,
    effect: { kind: "host", op: "try-again", arg: anywayArg(offer.accountId) },
  };
}

/** The feed line once the captain used an account anyway. */
export function usedAnywayLine(label: string, until: number): string {
  return m.cardUseAnywayUsed({ account: label, time: clockTime(until) });
}
