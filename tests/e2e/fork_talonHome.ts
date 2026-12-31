import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SPOKEN_FORMS_FILE, SPOKEN_FORMS_FOLDER } from "../../src/shared/cursorlessWords";

/**
 * A home whose Talon wrote the person's own Cursorless words, as
 * cursorless-talon writes them (docs/hats.md, "The cheatsheet").
 * @journey-area src/main/cursorless/
 * @journey-area src/web/fork_standIns.ts
 */
export function talonWordsHome(homeDir: string): void {
  const folder = join(homeDir, SPOKEN_FORMS_FOLDER);
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, SPOKEN_FORMS_FILE),
    JSON.stringify({
      version: 0,
      spokenForms: [{ type: "simpleScopeTypeType", id: "character", spokenForms: ["car"] }],
    }),
  );
}
