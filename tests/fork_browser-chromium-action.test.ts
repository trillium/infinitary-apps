import { spawnSync } from "node:child_process";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { loadYamlFile } from "./helpers/releaseWorkflows.ts";
import { scratchDir } from "./helpers/scratchDirs";

type Step = { id?: string; name?: string; run?: string; with?: Record<string, string> };
const { steps } = (
  loadYamlFile(".github/actions/browser-chromium/action.yml") as { runs: { steps: Step[] } }
).runs;
const plan = steps.find((step) => step.id === "chromium-plan")!;
const bounded = join(process.cwd(), ".github/actions/browser-chromium/fork_bounded.mjs");

it("keys the Chromium cache on the pinned Playwright version", () => {
  const dir = scratchDir("infinitary-chromium-plan-");
  const output = join(dir, "output");
  writeFileSync(output, "");
  const version = JSON.parse(readFileSync("package.json", "utf8")).devDependencies[
    "@playwright/test"
  ];
  const ran = spawnSync(
    "bash",
    ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", plan.run!],
    {
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        RUNNER_OS: "Linux",
        RUNNER_ARCH: "X64",
        GITHUB_OUTPUT: output,
      },
      encoding: "utf8",
    },
  );
  expect(ran.status, ran.stderr).toBe(0);
  expect(readFileSync(output, "utf8")).toBe(
    `key=chromium-Linux-X64-pw${version}\ndir=${dir}/.cache/ms-playwright\n`,
  );
});

it("stops an install's whole process group at the limit, child that holds a lock included", async () => {
  const dir = scratchDir("infinitary-bounded-");
  const pidFile = join(dir, "child.pid");
  const program = join(dir, "install");
  // Like pnpm exec: starts the program that does the work, then waits on it.
  writeFileSync(program, `#!/bin/bash\nsleep 30 &\necho $! > "${pidFile}"\nwait\n`);
  chmodSync(program, 0o755);
  const started = Date.now();
  const ran = spawnSync("node", [bounded, "0.5", program], { encoding: "utf8" });
  expect(ran.status).toBe(124);
  expect(Date.now() - started).toBeLessThan(10_000);
  const child = Number(readFileSync(pidFile, "utf8"));
  // A killed child stays a zombie until its new parent reaps it, so it is polled.
  await vi.waitFor(() => expect(() => process.kill(child, 0)).toThrow());
});

it("passes a finished install's exit status through", () => {
  expect(spawnSync("node", [bounded, "30", "true"]).status).toBe(0);
  expect(spawnSync("node", [bounded, "30", "bash", "-c", "exit 3"]).status).toBe(3);
});
