import { z } from "zod";
import { conditionWords, type UseWhenCondition } from "./accountUseWhen";
import * as m from "./i18n/messages.generated";
import { clockTime } from "./quota";
import { boundsNothing } from "./quotaSignals";

/**
 * Use anyway (docs/use-when.md, "Use anyway"): the captain's one click that
 * sets an account's Use when rule aside until the account's next reset, when
 * the rule alone holds an account that still has room. Offered on the first
 * mate's spent-allowance card and on a task's could-not-start line. These are
 * the pure pieces both the core and the window read.
 */

/**
 * The spent-allowance card's Use anyway rides the card's `try-again` host
 * operation, as its attempt does (`spentAttemptArg`): the argument names the
 * account under this prefix, which no account id carries, so phones and older
 * windows draw it as any button and the seat tells the two apart.
 */
const USE_ANYWAY_PREFIX = "use-anyway:";

export function anywayArg(accountId: string): string {
  return `${USE_ANYWAY_PREFIX}${accountId}`;
}

/** The account a `try-again` argument uses anyway, else undefined. */
export function anywayOf(arg: string): string | undefined {
  return arg.startsWith(USE_ANYWAY_PREFIX) ? arg.slice(USE_ANYWAY_PREFIX.length) : undefined;
}

/** When each account's rule stops being set aside, in ms, by account key (`accountKeyOn`). */
export const anywayPassesSchema = z.record(z.string().min(1), z.number());
export type UseAnywayPasses = z.infer<typeof anywayPassesSchema>;

/** Whether a pass ending at `until` still sets the rule aside at `now`. */
export function passHolds(until: number | undefined, now: number): boolean {
  return until !== undefined && now < until;
}

type ResetWindow = { id: string; percentRemaining?: number; resetsAtMs?: number };

/**
 * An account's next reset: the soonest reset still ahead among the windows of
 * its reading that bound its allowance (a Claude account's five-hour session
 * before its week). Credits past the plan bound nothing and are left out.
 * Undefined when the reading names none, so nothing is offered without an end.
 */
export function nextResetOf(windows: readonly ResetWindow[], now: number): number | undefined {
  let soonest: number | undefined;
  for (const window of windows) {
    if (window.percentRemaining === undefined || boundsNothing(window.id)) continue;
    const at = window.resetsAtMs;
    if (at === undefined || at <= now) continue;
    if (soonest === undefined || at < soonest) soonest = at;
  }
  return soonest;
}

/**
 * The offer a task's saved start notice carries: the account by its key and
 * the reset the click sets the rule aside until.
 */
export const anywayOfferSchema = z.strictObject({
  account: z.string().min(1),
  until: z.number(),
});
export type UseAnywayOffer = z.infer<typeof anywayOfferSchema>;

/**
 * The first mate's move onto an account on a Use anyway pass: the account it
 * left and the account it moved to. Its end is that account's pass, read
 * where the pass is kept, so a pass set again carries the end with it.
 */
export const anywaySeatMoveSchema = z.strictObject({
  from: z.string().min(1),
  to: z.string().min(1),
});
export type AnywaySeatMove = z.infer<typeof anywaySeatMoveSchema>;

/**
 * An account with room that only its Use when rule holds: the account, how
 * much of its allowance is left, the condition that skips it with the agents
 * it counts, and its next reset.
 */
export type RuleHeldAccount = {
  accountId: string;
  label: string;
  left: number;
  by: UseWhenCondition | "say";
  agents: number;
  until: number;
};

/** The rule's words for what holds the account: the condition, and the count an agents cap reads. */
export function ruleHoldWords(held: Pick<RuleHeldAccount, "by" | "agents">): string {
  if (held.by === "say") return m.cardUseAnywayHeldSay();
  if (held.by.k !== "agents") return conditionWords(held.by);
  return m.cardUseAnywayHeldAgents({ count: held.by.max, agents: String(held.agents) });
}

/** One sentence naming the account, its room and the rule that holds it. */
export function ruleHeldSentence(held: Omit<RuleHeldAccount, "accountId" | "until">): string {
  return m.cardUseAnywayHeld({
    account: held.label,
    left: String(Math.round(held.left)),
    rule: ruleHoldWords(held),
  });
}

/**
 * The button's words: the time of day the rule is set aside until. The
 * account is named in the words beside it, so a long sign-in name never
 * stretches a narrow card's buttons.
 */
export function anywayLabel(until: number): string {
  return m.cardUseAnywayUntil({ time: clockTime(until) });
}
