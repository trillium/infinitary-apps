import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { BrowserCommand } from "vitest/node";

/** Where scripts/generate-phone-cards.ts writes each phone's read-aloud script. */
const READ_SCRIPTS = {
  ios: "ios/Infinitary/InfinitaryApp/CardAssets/CardRead.generated.js",
  android: "android/app/src/main/assets/cards/CardRead.generated.js",
} as const;

export type ReadScriptPhone = keyof typeof READ_SCRIPTS;

let writing: Promise<unknown> | undefined;

/**
 * The read-aloud script a phone's build writes (.capabilities/phone-read-a-card-aloud.md). Git holds none of the
 * phone's generated files, and an install that skips them (`INFINITARY_PHONE_FILES=skip`, as the branch check's
 * browser job installs) writes none, so the generator writes the card files when the script is missing. A test
 * that imported the file instead failed to load there, and the dev server's failed import broke the browser tests
 * running beside it. The generator runs once per test process and never blocks the process while it builds.
 */
export async function phoneReadScript(root: string, phone: ReadScriptPhone): Promise<string> {
  const path = join(root, READ_SCRIPTS[phone]);
  if (!existsSync(path)) {
    writing ??= promisify(execFile)(
      process.execPath,
      ["scripts/generate-phone-cards.ts", "--files-only"],
      { cwd: root, maxBuffer: 64 * 1024 * 1024 },
    );
    await writing;
  }
  return readFile(path, "utf8");
}

/** The browser command a read-aloud test asks for its phone's script by. */
export const phoneReadScriptCommand: BrowserCommand<[phone: ReadScriptPhone]> = async (
  { project },
  phone,
) => phoneReadScript(project.config.root, phone);
