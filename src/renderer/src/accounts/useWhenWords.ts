import type {
  AccountUseWhen,
  UseWhenCondition,
  UseWhenState,
  useWhenDays,
} from "@shared/accountUseWhen";
import {
  formatDate,
  formatDateTime,
  formatList,
  formatNumber,
  formatTime,
} from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { RecommendationOutcomes } from "@shared/recommendationTool";

/**
 * The words Use when speaks on a row and on the phone's page
 * (docs/use-when.md, "In Settings"): pure, so the phone's script runs them too.
 */

export const hourWords = (hour: number) =>
  formatTime(new Date(2000, 0, 1, hour), { hour: "numeric" });

export const daysWords = (days: (typeof useWhenDays)[number]) =>
  days === "every"
    ? m.settingsUseWhenDaysEvery()
    : days === "weekdays"
      ? m.settingsUseWhenDaysWeekdays()
      : m.settingsUseWhenDaysWeekends();

/** A moment in few words: the time today, the weekday and time within the week, else the date. */
export const clockWords = (at: number, now: number = Date.now()) => {
  const date = new Date(at);
  const time =
    date.getMinutes() === 0
      ? { hour: "numeric" as const }
      : { hour: "numeric" as const, minute: "2-digit" as const };
  if (date.toDateString() === new Date(now).toDateString()) return formatTime(date, time);
  if (at - now < 6 * 24 * 60 * 60 * 1000)
    return formatDateTime(date, { weekday: "short", ...time });
  return formatDate(date, { month: "short", day: "numeric" });
};

export const hoursOf = (rule: AccountUseWhen | undefined) =>
  rule?.when.find((c): c is Extract<UseWhenCondition, { k: "hours" }> => c.k === "hours");

function conditionSummary(condition: UseWhenCondition, rule: AccountUseWhen): string {
  switch (condition.k) {
    case "hours": {
      const from = hourWords(condition.from);
      const to = hourWords(condition.to);
      return condition.days === "every"
        ? m.settingsUseWhenSumHours({ from, to })
        : m.settingsUseWhenSumHoursDays({ from, to, days: daysWords(condition.days) });
    }
    case "keep":
      return m.settingsUseWhenSumKeep({ pct: formatNumber(condition.pct) });
    case "stretch":
      return hoursOf(rule)
        ? m.settingsUseWhenSumStretchNight({ points: formatNumber(condition.points) })
        : m.settingsUseWhenSumStretchDay({ points: formatNumber(condition.points) });
    case "agents":
      return m.settingsUseWhenSumAgents({ count: condition.max });
    case "away":
      return m.settingsUseWhenSumAway({ minutes: formatNumber(condition.minutes) });
    case "only":
      return condition.who === "crew"
        ? m.settingsUseWhenSumCrew()
        : m.settingsUseWhenSumFirstMate();
    case "tool":
      return m.settingsUseWhenSumTool();
  }
}

/** The line's words for a rule: "always", "only when I say", or its conditions in the order saved. */
export const isAlways = (rule: AccountUseWhen | undefined) =>
  !rule || (rule.use === "rules" && rule.when.length === 0);

export function ruleSummary(rule: AccountUseWhen | undefined): string {
  if (!rule || isAlways(rule)) return m.settingsUseWhenAlways();
  if (rule.use === "say") return m.settingsUseWhenSay();
  return formatList(rule.when.map((condition) => conditionSummary(condition, rule)));
}

/** What holds the account now, in a few words for its row's tag; null while its rules allow it. */
export function stateTag(
  state: UseWhenState | undefined,
  rule: AccountUseWhen | undefined,
): string | null {
  // Use anyway sets the rule aside until the account's next reset, and the row says so.
  if (state?.passUntil !== undefined)
    return m.settingsUseWhenTagUsedAnyway({ time: clockWords(state.passUntil) });
  if (!state || state.ok || !state.by) return null;
  if (state.by === "say") return m.settingsUseWhenTagSay();
  switch (state.by.k) {
    case "hours":
      return state.until !== undefined
        ? m.settingsUseWhenTagWaitsFor({ time: clockWords(state.until) })
        : m.settingsUseWhenTagHours();
    case "keep":
      return state.noReading
        ? m.settingsUseWhenTagNoReading()
        : m.settingsUseWhenTagKeeps({ pct: formatNumber(state.by.pct) });
    case "stretch":
      if (state.noReading) return m.settingsUseWhenTagNoReading();
      return hoursOf(rule)
        ? m.settingsUseWhenTagUsedNight({ used: formatNumber(state.used ?? state.by.points) })
        : m.settingsUseWhenTagUsedDay({ used: formatNumber(state.used ?? state.by.points) });
    case "agents":
      return m.settingsUseWhenTagFull({
        agents: formatNumber(state.agents),
        max: formatNumber(state.by.max),
      });
    case "away":
      return m.settingsUseWhenTagAway();
    case "only":
      return m.settingsUseWhenTagFirstMate();
    case "tool":
      return state.tool === "unlisted"
        ? m.settingsUseWhenTagToolUnlisted()
        : state.tool === "unset"
          ? m.settingsUseWhenTagToolUnset()
          : m.settingsUseWhenTagToolSilent();
  }
}

/** Why this account: the rule that skipped it, or that it is allowed or preferred. */
export function whyWords(
  state: UseWhenState | undefined,
  rule: AccountUseWhen | undefined,
  pinned: boolean,
  toolOutcome?: RecommendationOutcomes[string],
): string {
  // A preference passes every condition but the agent cap, so a full account is skipped even when preferred.
  const own =
    state?.passUntil !== undefined
      ? m.settingsUseWhenWhyUsedAnyway({ time: clockWords(state.passUntil) })
      : state && !state.ok && state.by
        ? skippedWords(state, rule)
        : state?.preferred || (pinned && state === undefined)
          ? m.settingsUseWhenWhyPreferred()
          : m.settingsUseWhenWhyAllowed();
  const tool = toolWords(toolOutcome);
  return tool ? `${own} ${tool}` : own;
}

/** What a tool that did not answer left behind: the usual ranking decides. */
function toolWords(outcome: RecommendationOutcomes[string] | undefined): string | null {
  switch (outcome) {
    case "silent":
      return m.settingsUseWhenToolSilentRanking();
    case "slow":
      return m.settingsUseWhenToolSlowRanking();
    case "failed":
      return m.settingsUseWhenToolFailedRanking();
    case "refused":
      return m.settingsUseWhenToolRefusedRanking();
    default:
      return null;
  }
}

function skippedWords(state: UseWhenState, rule: AccountUseWhen | undefined): string {
  const by = state.by;
  if (!by) return m.settingsUseWhenWhyAllowed();
  const reason = (() => {
    if (by === "say") return m.settingsUseWhenWhySay();
    switch (by.k) {
      case "hours":
        return m.settingsUseWhenWhyHours({
          from: hourWords(by.from),
          to: hourWords(by.to),
          days: daysWords(by.days),
        });
      case "keep":
        return state.noReading
          ? m.settingsUseWhenWhyNoReading()
          : m.settingsUseWhenWhyKeep({ pct: formatNumber(by.pct) });
      case "stretch":
        if (state.noReading) return m.settingsUseWhenWhyNoReading();
        return hoursOf(rule)
          ? m.settingsUseWhenWhyStretchNight({ points: formatNumber(by.points) })
          : m.settingsUseWhenWhyStretchDay({ points: formatNumber(by.points) });
      case "agents":
        return m.settingsUseWhenWhyAgents({ max: by.max });
      case "away":
        return m.settingsUseWhenWhyAway({ minutes: formatNumber(by.minutes) });
      case "only":
        return m.settingsUseWhenWhyFirstMate();
      case "tool":
        return state.tool === "unlisted"
          ? m.settingsUseWhenWhyToolUnlisted()
          : state.tool === "unset"
            ? m.settingsUseWhenWhyToolUnset()
            : m.settingsUseWhenWhyToolSilent();
    }
  })();
  return state.until !== undefined
    ? m.settingsUseWhenWhySkippedUntil({ reason, time: clockWords(state.until) })
    : m.settingsUseWhenWhySkipped({ reason });
}

/** A model its own rule passed over, as a task's Why this model says it: the condition and, when a clock decides, when it allows again. */
export function modelSkippedWords(by: UseWhenCondition, until: number | undefined): string {
  return skippedWords(
    { ok: false, by, ...(until !== undefined ? { until } : {}), agents: 0, preferred: false },
    undefined,
  );
}

/** The words under a row whose account crew work prefers: its end, and the way back. */
export function preferWords(preferEnd: number | undefined): string {
  return preferEnd === undefined
    ? m.settingsUseWhenPreferSwitched()
    : m.settingsUseWhenPreferHour({ time: clockWords(preferEnd) });
}

/** A rule as one mark for the phone's row: "Use when: 11 PM–7 AM, above 40% left". */
export const markWords = (rule: AccountUseWhen) =>
  m.settingsUseWhenMark({ rule: ruleSummary(rule) });
