import type {
  AccountUseWhen,
  UseWhenCondition,
  UseWhenState,
  useWhenDays,
} from "@shared/accountUseWhen";
import { formatTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";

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

export const clockWords = (at: number) => {
  const date = new Date(at);
  return formatTime(
    date,
    date.getMinutes() === 0 ? { hour: "numeric" } : { hour: "numeric", minute: "2-digit" },
  );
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
      return m.settingsUseWhenSumKeep({ pct: String(condition.pct) });
    case "stretch":
      return hoursOf(rule)
        ? m.settingsUseWhenSumStretchNight({ points: String(condition.points) })
        : m.settingsUseWhenSumStretchDay({ points: String(condition.points) });
    case "agents":
      return m.settingsUseWhenSumAgents({ count: String(condition.max) });
    case "away":
      return m.settingsUseWhenSumAway({ minutes: String(condition.minutes) });
    case "only":
      return condition.who === "crew"
        ? m.settingsUseWhenSumCrew()
        : m.settingsUseWhenSumFirstMate();
  }
}

/** The line's words for a rule: "always", "only when I say", or its conditions in the order saved. */
export function ruleSummary(rule: AccountUseWhen | undefined): string {
  if (!rule || (rule.use === "rules" && rule.when.length === 0)) return m.settingsUseWhenAlways();
  if (rule.use === "say") return m.settingsUseWhenSay();
  return rule.when.map((condition) => conditionSummary(condition, rule)).join(", ");
}

/** What holds the account now, in a few words for its row's tag; null while its rules allow it. */
export function stateTag(
  state: UseWhenState | undefined,
  rule: AccountUseWhen | undefined,
): string | null {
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
        : m.settingsUseWhenTagKeeps({ pct: String(state.by.pct) });
    case "stretch":
      if (state.noReading) return m.settingsUseWhenTagNoReading();
      return hoursOf(rule)
        ? m.settingsUseWhenTagUsedNight({ used: String(state.used ?? state.by.points) })
        : m.settingsUseWhenTagUsedDay({ used: String(state.used ?? state.by.points) });
    case "agents":
      return m.settingsUseWhenTagFull({ agents: String(state.agents), max: String(state.by.max) });
    case "away":
      return m.settingsUseWhenTagAway();
    case "only":
      return m.settingsUseWhenTagFirstMate();
  }
}

/** Why this account: the rule that skipped it, or that it is allowed or preferred. */
export function whyWords(
  state: UseWhenState | undefined,
  rule: AccountUseWhen | undefined,
  pinned: boolean,
): string {
  if (state?.preferred || (pinned && state === undefined)) return m.settingsUseWhenWhyPreferred();
  if (!state || state.ok || !state.by) return m.settingsUseWhenWhyAllowed();
  const by = state.by;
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
          : m.settingsUseWhenWhyKeep({ pct: String(by.pct) });
      case "stretch":
        if (state.noReading) return m.settingsUseWhenWhyNoReading();
        return hoursOf(rule)
          ? m.settingsUseWhenWhyStretchNight({ points: String(by.points) })
          : m.settingsUseWhenWhyStretchDay({ points: String(by.points) });
      case "agents":
        return m.settingsUseWhenWhyAgents({ max: String(by.max) });
      case "away":
        return m.settingsUseWhenWhyAway({ minutes: String(by.minutes) });
      case "only":
        return m.settingsUseWhenWhyFirstMate();
    }
  })();
  const skipped = m.settingsUseWhenWhySkipped({ reason });
  return state.until !== undefined
    ? `${skipped} ${m.settingsUseWhenWhyUntil({ time: clockWords(state.until) })}`
    : skipped;
}

/** The words under a row whose account crew work prefers: its end, and the way back. */
export function preferWords(preferEnd: number | undefined): string {
  return preferEnd === undefined
    ? m.settingsUseWhenPreferSwitched()
    : m.settingsUseWhenPreferHour({ time: clockWords(preferEnd) });
}
