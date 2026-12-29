import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { expect } from "vitest";
import { hostEnv } from "../../src/core/hostEnv";
import { scratchDir } from "./scratchDirs";

const found = new Map<string, readonly [string, ...string[]]>();

/**
 * The program, and any first argument, that starts the pnpm `packageManager`
 * names, for a test that points pnpm at a stand-in registry.
 *
 * A pnpm of another version switches to the one a project pins, and asks the
 * registry its settings name for it. On a Mac whose own pnpm is 12, that was
 * the stand-in, which publishes no pnpm, so every install failed with a 404
 * before it began. Asked here with the machine's own settings, pnpm finds the
 * pinned version where it keeps it, and names the file it runs from to the
 * scripts it starts.
 */
export function pinnedPnpm(packageManager: string): readonly [string, ...string[]] {
  const known = found.get(packageManager);
  if (known) return known;
  const folder = scratchDir("infinitary-pinned-pnpm-");
  const scripts = { where: "node -p process.env.npm_execpath" };
  writeFileSync(
    join(folder, "package.json"),
    JSON.stringify({ name: "pinned", version: "1.0.0", packageManager, scripts }),
  );
  const asked = spawnSync("pnpm", ["run", "--silent", "where"], {
    cwd: folder,
    env: {
      ...hostEnv(),
      PATH: `${dirname(process.execPath)}${delimiter}${hostEnv().PATH ?? ""}`,
      // Unset, pnpm installs first and prints that install's lines too.
      pnpm_config_verify_deps_before_run: "false",
    },
    encoding: "utf8",
  });
  expect(asked.status, asked.error?.message ?? asked.stderr).toBe(0);
  const file = asked.stdout.trim();
  // pnpm's npm package runs from a script, its standalone build from a program.
  const start = /\.[cm]?js$/.test(file) ? ([process.execPath, file] as const) : ([file] as const);
  found.set(packageManager, start);
  return start;
}
