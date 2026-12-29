import { z } from "zod";

/**
 * One routine call a crewmate made itself under Just handle it
 * (docs/fleet.md, "Decision cards"), kept in a progress line's data under
 * `decided`: the question it faced, what it chose, why, and how the
 * captain changes it.
 */
export const decidedEntrySchema = z.strictObject({
  question: z.string(),
  choice: z.string(),
  why: z.string(),
  change: z.string(),
});
export type DecidedEntry = z.infer<typeof decidedEntrySchema>;

/** The key a progress event keeps its decided entry under. */
export const DECIDED_NOTE_KEY = "decided";

/** An entry's fields cut to a line each, so one note never carries a document. */
export function cleanDecided(entry: DecidedEntry): DecidedEntry {
  const line = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 300);
  return {
    question: line(entry.question),
    choice: line(entry.choice),
    why: line(entry.why),
    change: line(entry.change),
  };
}

/** A decided entry with the time its progress line was written. */
export const decidedItemSchema = decidedEntrySchema.extend({ at: z.number() });
export type DecidedItem = z.infer<typeof decidedItemSchema>;

/** The most a task's Decided for you list holds, so one chatty crewmate never grows the read without bound. */
export const DECIDED_LIST_LIMIT = 100;

function questionKey(question: string): string {
  return question.replace(/\s+/g, " ").trim().toLowerCase();
}

/** The key a compacted row keeps the decided entries of the lines it folded under. */
export const DECIDED_FOLDED_KEY = "decidedFolded";

type DecidedSource = { at: number; kind: string; data?: Record<string, unknown> | null };

/** Every decided entry the events carry: a progress line's own, and those a compacted row kept for the lines it folded. */
function decidedCandidates(events: readonly DecidedSource[]): DecidedItem[] {
  const found: DecidedItem[] = [];
  for (const event of events) {
    if (event.kind === "progress") {
      const read = decidedEntrySchema.safeParse(event.data?.[DECIDED_NOTE_KEY]);
      if (read.success) found.push({ ...read.data, at: event.at });
    } else if (event.kind === "compacted") {
      const kept = event.data?.[DECIDED_FOLDED_KEY];
      if (!Array.isArray(kept)) continue;
      for (const item of kept) {
        const read = decidedItemSchema.safeParse(item);
        if (read.success) found.push(read.data);
      }
    }
  }
  return found;
}

/**
 * The task's Decided for you list: every progress line's decided entry,
 * newest first. A later entry for the same question replaces the earlier
 * one, which is how a reply that changes a call shows: the crewmate records
 * the new choice under the same question.
 */
export function decidedListOf(events: readonly DecidedSource[]): DecidedItem[] {
  const seen = new Set<string>();
  const list: DecidedItem[] = [];
  for (const item of decidedCandidates(events).sort((a, b) => b.at - a.at)) {
    const key = questionKey(item.question);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push(item);
    if (list.length >= DECIDED_LIST_LIMIT) break;
  }
  return list;
}

/**
 * The list a compaction keeps when it folds these events into one row, so a
 * long task's older calls outlive the timeline cap (`compactTimeline`).
 */
export function decidedKeptOnFold(folded: readonly DecidedSource[]): DecidedItem[] {
  return decidedListOf(folded);
}

/**
 * What a decided note's answer hands back to the crewmate: the whole list so
 * far, so its final report and a merge card can fold it under Decided for
 * you even after its conversation was folded.
 */
export function decidedListAnswer(list: readonly DecidedItem[]): string {
  if (list.length === 0) return "";
  const shown = list.slice(0, 30).map((item) => `- ${item.question} -> ${item.choice}`);
  // i18n-exempt: an answer served to the crewmate's model, never shown to a person
  const more = list.length > shown.length ? `\n(and ${list.length - shown.length} older)` : "";
  // i18n-exempt: an answer served to the crewmate's model, never shown to a person
  return `\nDecided for you so far, newest first (fold this list under Decided for you in your final report and in a merge card's body):\n${shown.join("\n")}${more}`;
}
