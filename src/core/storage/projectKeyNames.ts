import {
  type NamedProject,
  nameToPart,
  projectNameParts,
  storedKeyOfNamed,
} from "@shared/taskKeys";
import type { AppDatabase } from "./db";

/**
 * Each project's name part by short key, as every project's name makes it
 * (`projectNameParts`): what a person writes in place of a short key when
 * the Task keys setting draws names. Read on demand, since a project can be
 * renamed; a stored key is never rewritten (D6).
 */
export function projectNamePartsIn(db: AppDatabase): ReadonlyMap<string, string> {
  // i18n-exempt: a query, never shown
  const rows = db.prepare("SELECT key, name FROM projects").all() as NamedProject[];
  return projectNameParts(rows);
}

/** The short key of the project whose name part is `input` (any case), or undefined. */
export function projectKeyOfName(db: AppDatabase, input: string): string | undefined {
  const wanted = nameToPart(input).toLowerCase();
  if (wanted === "") return undefined;
  for (const [key, part] of projectNamePartsIn(db)) if (part.toLowerCase() === wanted) return key;
  return undefined;
}

/**
 * The stored key a project's name and number, `lighthouse-4`, name here as `LIGH-4` does (the Task
 * keys setting), with a hyphen, an en dash or spaces; null when none does.
 */
export function storedKeyNamedIn(db: AppDatabase, input: string): string | null {
  return storedKeyOfNamed(input, projectNamePartsIn(db));
}
