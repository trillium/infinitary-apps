import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { biomeStep } from "../scripts/check-changed.ts";
import { heldPnpm, PROJECT_ROOT } from "../scripts/held-pnpm.ts";
import { journeyArguments } from "../scripts/journey-runs.ts";
import { repetitionArgs } from "../scripts/unit-repeats.ts";

// FORK-1263 and FORK-1278: on a Mac whose system pnpm is pnpm 12, pnpm starts each command in a process
// group of its own. Under a load hold that put the work a held gate started through pnpm outside the hold's
// group: the line refused the local Mac journey route's nested ask, and measured 249 MiB in the route's group
// while its build used about 5.6 GiB. Fixture: the files of the parallel lane FORK-1220's refused run named,
// the arguments the gates build for them, and a hold as the load wrapper sets it.
const files = [
  "tests/e2e/activity-runs.spec.ts",
  "tests/e2e/whats-new.spec.ts",
  "tests/e2e/window-size.spec.ts",
];
const held = { ...process.env, INFINITARY_LOAD_HOLD: "135eb6fe-44c5-4911-9423-4e5d417f9968" };
const groupOf = (pid: number) =>
  execFileSync("ps", ["-o", "pgid=", "-p", String(pid)], { encoding: "utf8" }).trim();

function run([program, args]: [string, string[]], cwd = PROJECT_ROOT) {
  return spawnSync(program, args, { cwd, env: held, encoding: "utf8" });
}

describe.skipIf(process.platform === "win32")(
  "a command a held gate runs through pnpm, under a load hold",
  () => {
    it("runs in the caller's process group, with the project's node_modules/.bin first on its PATH", () => {
      const report = `const { execFileSync } = require("node:child_process");
const group = execFileSync("ps", ["-o", "pgid=", "-p", String(process.pid)], { encoding: "utf8" }).trim();
console.log(JSON.stringify({ group, path: process.env.PATH.split(":")[0] }));`;
      const started = run(heldPnpm(["exec", "node", "-e", report], held));
      expect(started.status, started.stderr).toBe(0);
      expect(JSON.parse(started.stdout)).toEqual({
        group: groupOf(process.pid),
        path: join(PROJECT_ROOT, "node_modules/.bin"),
      });
    });

    it("starts the project's own command with the arguments that followed exec", () => {
      const version = (
        JSON.parse(
          readFileSync(join(PROJECT_ROOT, "node_modules/vitest/package.json"), "utf8"),
        ) as { version: string }
      ).version;
      const started = run(heldPnpm(["exec", "vitest", "--version"], held), tmpdir());
      expect(started.status, started.stderr).toBe(0);
      expect(started.stdout).toContain(`vitest/${version}`);
      for (const args of [
        journeyArguments(files, ["--grep", "@mac-only", "--workers", "2"]),
        repetitionArgs(["tests/held-pnpm.test.ts"], undefined, "2") ?? [],
        biomeStep(files)?.args ?? [],
      ])
        expect(heldPnpm(args, held)).toEqual([
          "/bin/sh",
          ["-c", expect.any(String), PROJECT_ROOT, ...args.slice(1)],
        ]);
    });

    // The route's `pnpm build` runs package.json's prebuild steps, then the build; a failed prebuild step stops it.
    it("runs a script's pre script first, from the project's root, and stops at the first that fails", () => {
      const scripts = {
        prebuild: "echo prebuild in $PWD",
        build: "echo build; exit 3",
        postbuild: "echo postbuild",
      };
      const started = run(heldPnpm(["build"], held, scripts), tmpdir());
      expect(started.stdout).toBe(`prebuild in ${PROJECT_ROOT}\nbuild\n`);
      expect(started.status).toBe(3);
    });
  },
);

it("with no hold, as in CI, still goes through pnpm", () => {
  expect(heldPnpm(journeyArguments(files), {})).toEqual([
    "pnpm",
    ["exec", "playwright", "test", "--no-deps", "--retries", "0", "--max-failures", "1", ...files],
  ]);
  expect(heldPnpm(["build"], {})).toEqual(["pnpm", ["build"]]);
});
