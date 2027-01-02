import { z } from "zod";

/**
 * Use when (docs/use-when.md): the rule an account keeps for when it may
 * serve, read by the one account pick right after Use on
 * (`AccountSelector.allows`). An account is By the rules (`use: "rules"`,
 * the default, with no condition it always serves) or Only when I say
 * (`use: "say"`, which serves only while it is the live Prefer for crew
 * work). Conditions must all hold. Everything here is pure: the pick
 * gathers the facts (`UseWhenFacts`) and `evaluateUseWhen` answers.
 */

export const USE_WHEN_MAX_CONDITIONS = 8;
/** The most agents one account's cap may allow; more is refused, never cut. */
export const USE_WHEN_MAX_AGENTS = 20;

export const useWhenDays = ["every", "weekdays", "weekends"] as const;
export type UseWhenDays = (typeof useWhenDays)[number];

export const useWhenConditionSchema = z.discriminatedUnion("k", [
  /** Hours on days, in the first mate's computer's time; `from` after `to` runs past midnight. */
  z.strictObject({
    k: z.literal("hours"),
    from: z.number().int().min(0).max(23),
    to: z.number().int().min(0).max(23),
    days: z.enum(useWhenDays),
  }),
  /** More than `pct` percent of the account's longest window left. */
  z.strictObject({ k: z.literal("keep"), pct: z.number().int().min(1).max(99) }),
  /** At most `points` points of it used per stretch of the rule's hours, or per day without hours. */
  z.strictObject({ k: z.literal("stretch"), points: z.number().int().min(1).max(100) }),
  /** At most `max` agents working on the account at once, on every computer. */
  z.strictObject({
    k: z.literal("agents"),
    max: z.number().int().min(1).max(USE_WHEN_MAX_AGENTS),
  }),
  /** Nobody at the captain's computers for `minutes` minutes. */
  z.strictObject({ k: z.literal("away"), minutes: z.number().int().min(1).max(1440) }),
  /** Only crew work, or only the first mate. */
  z.strictObject({ k: z.literal("only"), who: z.enum(["crew", "firstmate"]) }),
  /** Only while the person's Recommendation tool names the account (docs/use-when.md, "Asking my tool"). */
  z.strictObject({ k: z.literal("tool") }),
]);
export type UseWhenCondition = z.infer<typeof useWhenConditionSchema>;

export const accountUseWhenSchema = z.strictObject({
  use: z.enum(["rules", "say"]),
  when: z.array(useWhenConditionSchema).max(USE_WHEN_MAX_CONDITIONS),
});
export type AccountUseWhen = z.infer<typeof accountUseWhenSchema>;

/** Every account's saved rule by account key (`accountKeyOn`); an absent key is By the rules, always. */
export const accountUseWhenMapSchema = z.record(z.string().min(1), accountUseWhenSchema);
export type AccountUseWhenMap = z.infer<typeof accountUseWhenMapSchema>;

/** What a share condition counts from: the percent left at a stretch's first reading. */
export const stretchBaselineSchema = z.strictObject({
  /** When the stretch began, in ms; a later stretch is a new one. */
  stretch: z.number(),
  left: z.number(),
});
export type StretchBaseline = z.infer<typeof stretchBaselineSchema>;
export const stretchBaselinesSchema = z.record(z.string().min(1), stretchBaselineSchema);

export type WorkKind = "crew" | "firstmate";

/** The facts a verdict reads, gathered by the pick. */
export type UseWhenFacts = {
  now: Date;
  kind: WorkKind;
  /** The account is the live Prefer for crew work (`preferHolds`). */
  preferred: boolean;
  /** The percent of the account's longest window left; undefined is no reading. */
  longestLeft?: number;
  /** When that window resets, in ms, when the reading says. */
  longestResetsAt?: number;
  /** The percent left at the current stretch's first reading, when one is kept. */
  stretchBaseline?: StretchBaseline;
  /** Agents working on the account now, on every computer. */
  agents: number;
  /** When someone was last at the captain's computers, in ms; undefined is nobody, ever, this run. */
  lastHereAt?: number;
  /** Someone is at the captain's computers right now. */
  hereNow: boolean;
  /**
   * What the Recommendation tool said of the account: `listed` names it,
   * `unlisted` answered without it, `silent` gave no usable answer and `unset`
   * means no tool is set. Absent, the tool is not read (the ask itself
   * gathers the accounts every other condition allows).
   */
  tool?: "listed" | "unlisted" | "silent" | "unset";
};

export type UseWhenVerdict =
  | { ok: true }
  | {
      ok: false;
      /** The record's words for the condition that skipped the account. */
      why: string;
      /** The first moment the rule could allow again, when a clock alone decides it. */
      until?: number;
      /**
       * What skipped the account, as typed facts a row words in its reader's
       * language (`why` stays the record's English): the condition that
       * failed, or `say` for Only when I say. `noReading` marks a share
       * condition that had nothing to read, and `used` the points a stretch
       * has spent.
       */
      by: UseWhenCondition | "say";
      noReading?: true;
      used?: number;
      /** Why the tool condition skipped the account, when it did. */
      tool?: "unlisted" | "silent" | "unset";
    };

/** The first hours condition of a rule; its stretches are the share condition's. */
function hoursOf(rule: AccountUseWhen): Extract<UseWhenCondition, { k: "hours" }> | undefined {
  return rule.when.find((c): c is Extract<UseWhenCondition, { k: "hours" }> => c.k === "hours");
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  // Calendar days, not 24 hours, so a clock change does not move the hour.
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function dayAllowed(days: UseWhenDays, weekday: number): boolean {
  const weekend = weekday === 0 || weekday === 6;
  return days === "every" || (days === "weekends" ? weekend : !weekend);
}

/**
 * The stretch of an hours condition that holds at `now`, as the day it
 * starts and its two ends; undefined when none does. A stretch past midnight
 * belongs to the day it starts. `from === to` is the whole day.
 */
function stretchAt(
  hours: Extract<UseWhenCondition, { k: "hours" }>,
  now: Date,
): { start: Date; end: Date } | undefined {
  const today = startOfDay(now);
  // A stretch that started yesterday and has not ended is still today's, `from === to` included.
  const candidates = hours.from < hours.to ? [0] : [0, -1];
  for (const offset of candidates) {
    const day = addDays(today, offset);
    if (!dayAllowed(hours.days, day.getDay())) continue;
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours.from);
    const end =
      hours.from === hours.to
        ? new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, hours.from)
        : hours.from < hours.to
          ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours.to)
          : new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, hours.to);
    if (now >= start && now < end) return { start, end };
  }
  return undefined;
}

/** The next moment an hours condition opens after `now`, looking a week ahead. */
function nextOpening(
  hours: Extract<UseWhenCondition, { k: "hours" }>,
  now: Date,
): number | undefined {
  const today = startOfDay(now);
  for (let offset = 0; offset <= 8; offset++) {
    const day = addDays(today, offset);
    if (!dayAllowed(hours.days, day.getDay())) continue;
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours.from);
    if (start > now) return start.getTime();
  }
  return undefined;
}

/**
 * The stretch a share condition counts in at `now`: its start in ms. The
 * rule's hours give it while they hold; with no hours it is the day; while
 * the hours do not hold nothing is counted (`undefined`).
 */
export function stretchStart(rule: AccountUseWhen, now: Date): number | undefined {
  const hours = hoursOf(rule);
  if (!hours) return startOfDay(now).getTime();
  return stretchAt(hours, now)?.start.getTime();
}

/** The condition's words in the record, which the picks' reasons carry. */
export function conditionWords(condition: UseWhenCondition): string {
  switch (condition.k) {
    case "hours":
      // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
      return `hours ${condition.from}:00-${condition.to}:00 ${condition.days}`;
    case "keep":
      // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
      return `keep ${condition.pct}% left`;
    case "stretch":
      // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
      return `at most ${condition.points} points per stretch`;
    case "agents":
      // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
      return `at most ${condition.max} agents at once`;
    case "away":
      // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
      return `nobody here for ${condition.minutes} minutes`;
    case "only":
      // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
      return condition.who === "crew" ? "only crew work" : "only the first mate";
    case "tool":
      // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
      return "only when my tool recommends it";
  }
}

/**
 * Whether an account serves now by its rule, and if not which condition
 * skipped it (its first failing condition in the order saved).
 *
 * Only when I say serves only while preferred, and then outside its own
 * conditions - except its agent cap, which no preference passes. A By the
 * rules account that is preferred likewise passes every condition but the
 * cap. The first mate's work reads the rule alike, bar the preference, which
 * is for crew work.
 */
export function evaluateUseWhen(
  rule: AccountUseWhen | undefined,
  facts: UseWhenFacts,
): UseWhenVerdict {
  const effective: AccountUseWhen = rule ?? { use: "rules", when: [] };
  const preferred = facts.preferred && facts.kind === "crew";
  for (const condition of effective.when) {
    if (condition.k !== "agents") continue;
    if (facts.agents >= condition.max)
      return { ok: false, why: conditionWords(condition), by: condition };
  }
  if (effective.use === "say") {
    return preferred
      ? { ok: true }
      : // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
        { ok: false, why: "only when you say", by: "say" };
  }
  if (preferred) return { ok: true };
  for (const condition of effective.when) {
    switch (condition.k) {
      case "agents":
        break;
      case "hours": {
        if (!stretchAt(condition, facts.now)) {
          const until = nextOpening(condition, facts.now);
          return {
            ok: false,
            why: conditionWords(condition),
            by: condition,
            ...(until ? { until } : {}),
          };
        }
        break;
      }
      case "keep": {
        if (facts.longestLeft === undefined)
          // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
          return {
            ok: false,
            why: `${conditionWords(condition)}: no reading`,
            by: condition,
            noReading: true,
          };
        if (!(facts.longestLeft > condition.pct)) {
          // The account rests until its longest window resets and the share is full again.
          const reset = facts.longestResetsAt;
          return {
            ok: false,
            why: conditionWords(condition),
            by: condition,
            ...(reset !== undefined && reset > facts.now.getTime() ? { until: reset } : {}),
          };
        }
        break;
      }
      case "stretch": {
        if (facts.longestLeft === undefined)
          // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
          return {
            ok: false,
            why: `${conditionWords(condition)}: no reading`,
            by: condition,
            noReading: true,
          };
        const baseline = facts.stretchBaseline;
        const start = stretchStart(effective, facts.now);
        // Outside the hours a stretch is not running: the hours condition says why.
        if (start === undefined || !baseline || baseline.stretch !== start) break;
        const used = Math.max(0, baseline.left - facts.longestLeft);
        if (used >= condition.points) {
          const hours = hoursOf(effective);
          const stretch = hours ? stretchAt(hours, facts.now) : undefined;
          const until = stretch
            ? stretch.end.getTime()
            : addDays(startOfDay(facts.now), 1).getTime();
          const next = hours ? nextOpening(hours, new Date(until - 1)) : until;
          // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
          return {
            ok: false,
            why: `${Math.round(used)}% used this stretch, at most ${condition.points}`,
            by: condition,
            used: Math.round(used),
            ...(next ? { until: next } : {}),
          };
        }
        break;
      }
      case "away": {
        if (facts.hereNow) return { ok: false, why: conditionWords(condition), by: condition };
        if (
          facts.lastHereAt !== undefined &&
          facts.now.getTime() - facts.lastHereAt < condition.minutes * 60_000
        )
          return {
            ok: false,
            why: conditionWords(condition),
            by: condition,
            until: facts.lastHereAt + condition.minutes * 60_000,
          };
        break;
      }
      case "only": {
        if (condition.who !== facts.kind)
          return { ok: false, why: conditionWords(condition), by: condition };
        break;
      }
      case "tool": {
        if (facts.tool === undefined || facts.tool === "listed") break;
        return {
          ok: false,
          // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
          why:
            facts.tool === "unlisted"
              ? `${conditionWords(condition)}: it did not name this account`
              : facts.tool === "unset"
                ? `${conditionWords(condition)}: no tool is set`
                : `${conditionWords(condition)}: it gave no answer`,
          by: condition,
          tool: facts.tool,
        };
      }
    }
  }
  return { ok: true };
}

/**
 * Whether a rule needs the account's reading, so a pick without one skips
 * the account and says so (a share condition with no reading skips).
 */
export function readsShare(rule: AccountUseWhen | undefined): boolean {
  return rule?.when.some((c) => c.k === "keep" || c.k === "stretch") === true;
}

/** The percent left of the longest window among `windows`, undefined with none read. */
export function longestWindowLeft(windows: readonly WindowReading[]): number | undefined {
  return longestWindow(windows)?.left;
}

type WindowReading = {
  percentRemaining?: number;
  startsAtMs?: number;
  resetsAtMs?: number;
  windowSeconds?: number;
};

/** The longest window among `windows` that has a reading: the percent left and when it resets. */
export function longestWindow(
  windows: readonly WindowReading[],
): { left: number; resetsAt?: number } | undefined {
  let best: { seconds: number; left: number; resetsAt?: number } | undefined;
  for (const window of windows) {
    if (window.percentRemaining === undefined) continue;
    const seconds =
      window.startsAtMs !== undefined &&
      window.resetsAtMs !== undefined &&
      window.resetsAtMs > window.startsAtMs
        ? (window.resetsAtMs - window.startsAtMs) / 1000
        : (window.windowSeconds ?? 0);
    if (!best || seconds > best.seconds)
      best = {
        seconds,
        left: window.percentRemaining,
        ...(window.resetsAtMs !== undefined ? { resetsAt: window.resetsAtMs } : {}),
      };
  }
  return (
    best && { left: best.left, ...(best.resetsAt !== undefined ? { resetsAt: best.resetsAt } : {}) }
  );
}

/**
 * How long a Prefer for crew work holds when it is set: an hour, or until it
 * is switched back (the default, as before it had an end).
 */
export const preferForSchema = z.enum(["hour", "switched"]);
export type PreferFor = z.infer<typeof preferForSchema>;

/** The hour a Prefer for crew work may last, in ms. */
export const PREFER_HOUR_MS = 3_600_000;

/** A Prefer for crew work's end: absent holds until it is switched back, else the moment it ends. */
export const preferEndsSchema = z.record(z.string().min(1), z.number());
export type PreferEnds = z.infer<typeof preferEndsSchema>;

/** Whether a preference still holds at `now` (`endsAt` absent holds until switched back). */
export function preferHolds(endsAt: number | undefined, now: number): boolean {
  return endsAt === undefined || now < endsAt;
}

/**
 * Whose work a Use anyway pass is for (docs/use-when.md, "Use anyway"): the
 * first mate's, or one task's. Every other work stays held by the rule.
 */
export const passForSchema = z.union([
  z.literal("firstmate"),
  z.strictObject({ taskId: z.string().min(1) }),
]);
export type PassFor = z.infer<typeof passForSchema>;

/** A live pass as the account's row reads it; `taskKey` is absent once the task's record is gone. */
export const rowPassSchema = z.strictObject({
  for: passForSchema,
  taskKey: z.string().min(1).optional(),
  until: z.number(),
});
export type RowPass = z.infer<typeof rowPassSchema>;

/**
 * What one account's rule says now, as the pick reads it for crew work
 * (`AccountSelector.ruleStates`): its row tag, the agents working on it and
 * whether it is the live Prefer for crew work. `by` and the facts after it
 * are `UseWhenVerdict`'s, typed so a row words them in its reader's language.
 */
export const useWhenStateSchema = z.strictObject({
  ok: z.boolean(),
  by: z.union([useWhenConditionSchema, z.literal("say")]).optional(),
  noReading: z.literal(true).optional(),
  used: z.number().optional(),
  tool: z.enum(["unlisted", "silent", "unset"]).optional(),
  until: z.number().optional(),
  agents: z.number().int().min(0),
  preferred: z.boolean(),
  /** The work the captain's Use anyway lets past the rule now, which still holds the rest. */
  passes: z.array(rowPassSchema).optional(),
});
export type UseWhenState = z.infer<typeof useWhenStateSchema>;
export const ruleStatesSchema = z.record(z.string().min(1), useWhenStateSchema);
export type UseWhenStates = z.infer<typeof ruleStatesSchema>;
