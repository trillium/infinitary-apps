import { z } from "zod";

/**
 * The person's own Talon words for Cursorless (docs/hats.md, "The cheatsheet"):
 * cursorless-talon writes every spoken form it has loaded, with the person's
 * own overrides, to `~/.cursorless/state.json` on the computer Talon runs on.
 * Cursorless's VS Code cheatsheet reads the same file. Its shape is
 * Cursorless's `TalonSpokenFormsPayload`, which the vendored
 * `getCheatsheetInfo` takes as its entries.
 */
export const SPOKEN_FORMS_FOLDER = ".cursorless";
export const SPOKEN_FORMS_FILE = "state.json";

/** The largest file read: Talon's own file is about 16 KB, so this is a guard, not a limit anyone meets. */
export const SPOKEN_FORMS_MAX_BYTES = 2_000_000;

const entrySchema = z.object({
  type: z.string().min(1).max(64),
  id: z.string().min(1).max(128),
  spokenForms: z.array(z.string().max(256)).max(64),
});
export type SpokenFormsEntry = z.infer<typeof entrySchema>;

const fileSchema = z.object({ spokenForms: z.array(entrySchema).max(5_000) });

/**
 * What the window's own computer answers when asked for the file: its
 * entries, or why there are none. `missing` is a computer where Talon never
 * wrote it; `unreadable` is a file that is there but is not Cursorless's, and
 * every paired browser's answer, as its page can read no file.
 */
export const spokenFormsAnswerSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("read"), entries: z.array(entrySchema).max(5_000) }),
  z.strictObject({ status: z.literal("missing") }),
  z.strictObject({ status: z.literal("unreadable") }),
]);
export type SpokenFormsAnswer = z.infer<typeof spokenFormsAnswerSchema>;

/** The answer for the file's text; any text that is not Talon's spoken forms is `unreadable`. */
export function spokenFormsFromText(text: string): SpokenFormsAnswer {
  try {
    const parsed = fileSchema.safeParse(JSON.parse(text));
    return parsed.success
      ? { status: "read", entries: parsed.data.spokenForms }
      : { status: "unreadable" };
  } catch {
    return { status: "unreadable" };
  }
}
