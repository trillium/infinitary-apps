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
