import { fileURLToPath } from "node:url";

/** The project's own Playwright command, the one `pnpm exec playwright` starts. */
export const PROJECT_PLAYWRIGHT = fileURLToPath(new URL("../node_modules/.bin/playwright", import.meta.url));

/**
 * FORK-1263: the program and arguments that run `pnpm <args>`, for a Playwright run.
 *
 * pnpm 12, the system pnpm on the fork's Macs, starts each command in a process group of its own,
 * the project's pinned pnpm it switches to included. Under a load hold that group is not the
 * hold's, so the line refuses the journeys' nested ask in Playwright's setup
 * (tests/e2e/globalSetup.ts) with "The inherited hold does not belong to this running process
 * group." and measures none of the run's work. There `exec playwright` starts the project's own
 * Playwright command instead, which stays in the caller's group. With no hold, as in CI, the
 * command goes through pnpm as before. Windows keeps pnpm: its command is a `.cmd` file, which a
 * spawn cannot start without a shell.
 */
export function heldPlaywright(
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): [string, string[]] {
  if (env.INFINITARY_LOAD_HOLD && process.platform !== "win32" && args[0] === "exec" && args[1] === "playwright")
    return [PROJECT_PLAYWRIGHT, args.slice(2)];
  return ["pnpm", [...args]];
}
