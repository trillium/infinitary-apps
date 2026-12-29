import type { SpokenFormsAnswer } from "@shared/cursorlessWords";
import { refusalOf } from "./cursorlessSupport";

/**
 * The person's first Talon word for an action, from their own
 * `~/.cursorless/state.json` (docs/hats.md, "The person's own Talon words");
 * undefined when there is no file, it cannot be read or it gives the action no
 * words.
 */
export function ownActionWord(answer: SpokenFormsAnswer, action: string): string | undefined {
  if (answer.status !== "read") return undefined;
  const entry = answer.entries.find((each) => each.type === "action" && each.id === action);
  return entry?.spokenForms[0] || undefined;
}

/**
 * The words the window answers an action it refuses, naming the action by the
 * person's own Talon word (`refusalOf` with that word), or null when the
 * action runs. The file is read on the window's own computer, the one Talon
 * presses keys on, and only for an action the window refuses, each time, so a
 * word Talon reloads names the next refusal.
 */
export async function ownRefusalOf(action: string | null): Promise<string | null> {
  const refused = refusalOf(action);
  if (refused === null || action === null) return refused;
  try {
    const answer = await window.infinitary.plugins.read("cursorless.cheatsheet", {});
    return refusalOf(action, ownActionWord(answer, action));
  } catch {
    // A refusal answers Talon whatever the file read does; the table's label is the answer when it fails.
    return refused;
  }
}
