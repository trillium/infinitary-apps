import * as m from "@shared/i18n/messages.generated";
import { type Said, said, saidLine } from "@shared/i18n/said";
import type {
  RecordedRun,
  ScheduleRecord,
  ScheduleSpec,
  ScheduleStore,
} from "../storage/scheduleStore";
import { computeNextFire } from "./scheduleTimes";

/**
 * A paced rule's interval (docs/automation.md, "A paced rule"): the
 * captain's standing direction lets an every-N-minutes rule slow itself
 * while its runs find nothing and snap back once one finds news. Whether a
 * run found news is the first mate's call, written as the first word of its
 * Found line; the host only applies the captain's ladder to that word,
 * within bounds it holds itself.
 */

/** The fastest a paced rule runs, and where news puts it back. */
export const PACE_FLOOR_MINUTES = 15;

/** The slowest a paced rule runs, however long it stays quiet. */
export const PACE_CEILING_MINUTES = 240;

/** Quiet runs in a row that slow a paced rule by one step (the interval doubles). */
export const QUIET_RUNS_PER_STEP = 3;

/** The runs read to count a streak: enough to reach the ceiling, never more. */
export const PACE_RUNS_READ =
  QUIET_RUNS_PER_STEP * Math.ceil(Math.log2(PACE_CEILING_MINUTES / PACE_FLOOR_MINUTES));

/**
 * Whether the closing words a run's turn ended with say it was quiet: the
 * last line that starts "Found:" names `quiet` as its first word. No such
 * line, or any other first word, is not quiet, so the rule never slows on a
 * run that did not say so.
 */
export function foundQuiet(found: string | undefined): boolean {
  if (!found) return false;
  const lines = found.split("\n").map((line) => line.trim());
  const last = lines.filter((line) => /^found:/i.test(line)).at(-1);
  if (!last) return false;
  const word = /^found:\s*([a-z]+)/i.exec(last)?.[1];
  return word?.toLowerCase() === "quiet";
}

/**
 * Quiet runs in a row, newest first: a handled run whose Found line says
 * quiet counts, a run still waiting is skipped, and any other run (news, no
 * Found line, taken back) ends the streak.
 */
export function quietStreak(runs: readonly Pick<RecordedRun, "delivery" | "found">[]): number {
  let streak = 0;
  for (const run of runs) {
    if (run.delivery === "waiting") continue;
    if (run.delivery !== "handled" || !foundQuiet(run.found)) break;
    streak += 1;
  }
  return streak;
}

/**
 * The interval a streak of quiet runs earns: the floor, doubled once for
 * every `QUIET_RUNS_PER_STEP` quiet runs in a row, never past the ceiling.
 * A pure function of the streak, so a missed or failed change is made right
 * by the next run, and no edit ever leaves the bounds.
 */
export function pacedMinutes(streak: number): number {
  const steps = Math.floor(Math.max(0, streak) / QUIET_RUNS_PER_STEP);
  return Math.min(PACE_CEILING_MINUTES, PACE_FLOOR_MINUTES * 2 ** Math.min(steps, 16));
}

/** The words that refuse pacing a rule that is not every N minutes, or comes from a project's files. */
// i18n-exempt: an app_change refusal the first mate reads; Settings never offers pacing
export const PACED_RULE_REFUSAL =
  "Only an automation that runs every N minutes, saved in the app, paces itself: give it an every-N-minutes spec, or leave paced out.";

/**
 * Whether a saved rule paces itself, `asked` undefined keeping what it had, and whether that
 * differs from before: pacing follows an every-N-minutes rule saved in the app, so a rule moved
 * off that schedule stops pacing, and asking to pace any other rule is refused.
 */
export function pacedOnSave(
  spec: ScheduleSpec,
  record: Pick<ScheduleRecord, "paced" | "source">,
  asked: boolean | undefined,
): { paced: boolean; repaced: boolean } {
  const paced = spec.kind === "every" && !record.source && (asked ?? record.paced === true);
  if (asked === true && !paced) throw new Error(PACED_RULE_REFUSAL);
  return { paced, repaced: paced !== (record.paced === true) };
}

/**
 * The Activity line a save that turns pacing on or off leaves, naming the rule by its label: a
 * save that changes only that says it alone.
 */
export function pacedWords(rule: string, on: boolean): string {
  return on ? m.automationPacedOn({ rule }) : m.automationPacedOff({ rule });
}

/** A paced rule's new interval: the rule to save, and its Activity line as a fact. */
export type PaceChange = { next: ScheduleRecord; line: { text: string; said: Said } };

/**
 * The change a paced rule's runs call for now, or undefined when none does:
 * a rule not paced, not every N minutes, from a project's files or not
 * turned on keeps its interval, and so does one already right. A change is
 * an edit to the schedule: it counts from now, makes a new revision, and
 * names the old and new interval and why.
 */
export function pacedChange(
  record: ScheduleRecord,
  runs: readonly Pick<RecordedRun, "delivery" | "found">[],
  now: number,
  rule: string,
): PaceChange | undefined {
  if (!record.paced || record.spec.kind !== "every" || record.source) return undefined;
  if (record.state !== "enabled") return undefined;
  const streak = quietStreak(runs);
  const to = pacedMinutes(streak);
  const from = record.spec.minutes;
  if (to === from) return undefined;
  const spec = { kind: "every" as const, minutes: to };
  const minutes = { from: String(from), to: String(to) };
  return {
    next: { ...record, spec, nextFire: computeNextFire(spec, now), revision: record.revision + 1 },
    line: saidLine(
      streak === 0
        ? said("automationPaceBack", { ...minutes, rule })
        : said("automationPaceChanged", { count: streak, ...minutes, rule }),
    ),
  };
}

/** `pacedChange` for the rule saved as `id`, reading as many of its runs as a streak needs. */
export function pacedChangeOf(
  store: Pick<ScheduleStore, "get" | "runs">,
  id: string,
  now: number,
  labelOf: (record: ScheduleRecord) => string,
): PaceChange | undefined {
  const record = store.get(id);
  const runs = record?.paced ? store.runs(id, PACE_RUNS_READ) : [];
  return record && pacedChange(record, runs, now, labelOf(record));
}
