import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The project's root, whose package.json and `node_modules/.bin` pnpm reads. */
export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// `sh -c <script> <root> [command...]` gives the root as $0 and the command as "$@".
const EXEC = 'PATH="$0/node_modules/.bin:$PATH"; export PATH; exec "$@"';
const IN_ROOT = 'cd "$0" && PATH="$0/node_modules/.bin:$PATH" && export PATH';

/**
 * FORK-1263, FORK-1278: the program and arguments that run `pnpm <args>` for a run that may hold a load-line place.
 *
 * pnpm 12, the system pnpm on the fork's Macs, starts each command in a process group of its own, the
 * project's pinned pnpm it switches to included, and has no setting that keeps it in the caller's group.
 * Under a load hold (`INFINITARY_LOAD_HOLD`) that group is not the hold's, so the line measures none of
 * the work, and a nested ask from it, such as the journeys' in Playwright's setup (tests/e2e/globalSetup.ts),
 * is refused with "The inherited hold does not belong to this running process group." There `sh` starts
 * what pnpm would, in the caller's group:
 * - `exec <command> [arguments]`: the command, found first in the project's `node_modules/.bin`, as `pnpm exec`
 *   finds it, with that folder first on its PATH.
 * - `<script>`, with no arguments: package.json's `pre<script>`, `<script>` and `post<script>`, each only after
 *   the one before it passed, from the project's root with `node_modules/.bin` first on PATH.
 * Either skips pnpm's check that the install matches the lockfile, which installs when it does not; a caller
 * that needs a current install runs one `pnpm` command first, as the local Mac journey route does before its build.
 * Anything else, every call with no hold, as in CI, and every call on Windows go through pnpm as before:
 * Windows has no `/bin/sh`, and there the line follows a run through a job object, not a process group
 * (docs/heavy-runs.md).
 */
export function heldPnpm(
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
  scripts?: Readonly<Record<string, string>>,
): [string, string[]] {
  const [first = "", ...rest] = args;
  if (env.INFINITARY_LOAD_HOLD && process.platform !== "win32") {
    if (first === "exec" && rest.length > 0) return ["/bin/sh", ["-c", EXEC, PROJECT_ROOT, ...rest]];
    const all = scripts ?? projectScripts();
    if (rest.length === 0 && all[first]) {
      const steps = [`pre${first}`, first, `post${first}`].flatMap((name) => (all[name] ? [`(${all[name]})`] : []));
      return ["/bin/sh", ["-c", `${IN_ROOT} && ${steps.join(" && ")}`, PROJECT_ROOT]];
    }
  }
  return ["pnpm", [...args]];
}

function projectScripts(): Record<string, string> {
  const manifest = JSON.parse(readFileSync(join(PROJECT_ROOT, "package.json"), "utf8")) as {
    scripts?: Record<string, string>;
  };
  return manifest.scripts ?? {};
}
