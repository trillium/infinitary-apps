import { open } from "node:fs/promises";
import { join } from "node:path";
import {
  SPOKEN_FORMS_FILE,
  SPOKEN_FORMS_FOLDER,
  SPOKEN_FORMS_MAX_BYTES,
  type SpokenFormsAnswer,
  spokenFormsFromText,
} from "@shared/cursorlessWords";

/**
 * Reads the person's own Talon words on this computer (docs/hats.md, "The
 * cheatsheet"): `<home>/.cursorless/state.json`, written by cursorless-talon.
 * It answers for the computer whose window asks, never for the first mate's
 * computer, so it is a host channel. A file that is not there is `missing`;
 * one that cannot be read, is too large or is not Talon's spoken forms is
 * `unreadable`, and the page shows Cursorless's own words either way.
 */
export async function readSpokenForms(home: string): Promise<SpokenFormsAnswer> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(join(home, SPOKEN_FORMS_FOLDER, SPOKEN_FORMS_FILE), "r");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "ENOENT" || code === "ENOTDIR"
      ? { status: "missing" }
      : { status: "unreadable" };
  }
  try {
    const { size } = await handle.stat();
    if (size > SPOKEN_FORMS_MAX_BYTES) return { status: "unreadable" };
    return spokenFormsFromText(await handle.readFile("utf8"));
  } catch {
    return { status: "unreadable" };
  } finally {
    await handle.close();
  }
}
