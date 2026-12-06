import type { ClaudeTokenPoolProblem, ClaudeTokenPoolView } from "@shared/claudeTokenPool";
import * as m from "@shared/i18n/messages.generated";
import { clockOf } from "./accountRows";

/** Why a change to the pool was refused, in the box's words. */
export const POOL_PROBLEM_WORDS: Record<ClaudeTokenPoolProblem, () => string> = {
  missing: m.settingsClaudePoolProblemMissing,
  reserve: m.settingsClaudePoolProblemReserve,
  allowance: m.settingsClaudePoolProblemAllowance,
  account: m.settingsClaudePoolProblemAccount,
  twice: m.settingsClaudePoolProblemTwice,
  token: m.settingsClaudePoolProblemToken,
  file: m.settingsClaudePoolProblemFile,
  "secrets-locked": m.settingsClaudePoolProblemSecretsLocked,
};

/** The box's line under its title: how many tokens, and which one the next turn runs on. */
export function poolSummary(view: ClaudeTokenPoolView): string {
  const count = view.tokens.length;
  if (count === 0) return m.settingsClaudePoolSummaryNone();
  if (view.overridden || !view.next) return m.settingsClaudePoolSummaryCount({ count });
  return m.settingsClaudePoolSummaryNext({ count, name: view.next.account });
}

/** The one sentence under "Next turn runs on": the reason that token was picked. */
export function poolNextReason(view: ClaudeTokenPoolView): string {
  if (view.overridden) return m.settingsClaudePoolOverridden();
  const next = view.next;
  if (view.tokens.length === 0) return m.settingsClaudePoolNextNone();
  if (!next)
    return view.blocked === "unreadable"
      ? m.settingsClaudePoolNextAllUnreadable()
      : m.settingsClaudePoolNextAllPaused();
  switch (next.why) {
    case "first":
      if (next.pausedAbove !== undefined) {
        const name = next.pausedAbove;
        if (next.low === "spent") return m.settingsClaudePoolNextPausedSpent({ name });
        if (next.low === "reserve") return m.settingsClaudePoolNextPausedReserve({ name });
        return m.settingsClaudePoolNextFirstPaused({ name });
      }
      if (next.low === "spent") return m.settingsClaudePoolNextFirstSpent();
      if (next.low === "reserve") return m.settingsClaudePoolNextFirstReserve();
      return next.roomRead ? m.settingsClaudePoolNextFirstRoom() : m.settingsClaudePoolNextFirst();
    case "most-left":
      return m.settingsClaudePoolNextMostLeft();
    case "every-held":
      return m.settingsClaudePoolNextEveryHeld({ time: clockOf(next.resetsAt ?? 0) });
    case "passed": {
      const name = next.passed?.account ?? "";
      switch (next.passed?.because) {
        case "held":
          return m.settingsClaudePoolNextPassedHeld({ name });
        case "spent":
          return m.settingsClaudePoolNextPassedSpent({ name });
        case "reserve":
          return m.settingsClaudePoolNextPassedReserve({ name });
        default:
          return m.settingsClaudePoolNextPassedUnreadable({ name });
      }
    }
  }
}
