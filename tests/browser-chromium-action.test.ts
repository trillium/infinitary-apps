import { spawnSync } from "node:child_process";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadYamlFile } from "./helpers/releaseWorkflows.ts";
import { scratchDir } from "./helpers/scratchDirs";

// DOTF-948: a Chromium install that stalled held a CI job for up to 2 hours.
// The action caches the browser folder by Playwright version and bounds the install.
type Step = { id?: string; name?: string; if?: string; uses?: string; run?: string; with?: Record<string, string> };
const { steps } = (
  loadYamlFile(".github/actions/browser-chromium/action.yml") as { runs: { steps: Step[] } }
).runs;
const find = (id: string) => steps.find((step) => step.id === id)!;
const install = steps.find((step) => step.name?.startsWith("Install Chromium"))!;

it("keys the Chromium cache on the pinned Playwright version", () => {
  const dir = scratchDir("infinitary-chromium-plan-");
  const output = join(dir, "output");
  writeFileSync(output, "");
  const version = JSON.parse(readFileSync("package.json", "utf8")).devDependencies["@playwright/test"];
  const ran = spawnSync("bash", ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", find("chromium-plan").run!], {
    env: { PATH: process.env.PATH, HOME: dir, RUNNER_OS: "Linux", RUNNER_ARCH: "X64", GITHUB_OUTPUT: output },
    encoding: "utf8",
  });
  expect(ran.status, ran.stderr).toBe(0);
  expect(readFileSync(output, "utf8")).toBe(
    `key=chromium-Linux-X64-pw${version}\ndir=${dir}/.cache/ms-playwright\n`,
  );
  expect(find("chromium-cache").with?.key).toContain("chromium-plan.outputs.key");
});

/** Runs the install step's script with a stand-in pnpm that exits as `codes` say, one per call. */
function runInstall(codes: number[]) {
  const dir = scratchDir("infinitary-chromium-install-");
  const log = join(dir, "calls");
  writeFileSync(log, "");
  writeFileSync(
    join(dir, "pnpm"),
    `#!/bin/bash\necho "$@" >> "${log}"\nn=$(wc -l < "${log}")\ncodes=(${codes.join(" ")})\nexit "\${codes[$((n-1))]}"\n`,
  );
  chmodSync(join(dir, "pnpm"), 0o755);
  const ran = spawnSync("bash", ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", install.run!], {
    env: { PATH: `${dir}:${process.env.PATH}` },
    encoding: "utf8",
  });
  return { status: ran.status, calls: readFileSync(log, "utf8").trim().split("\n").filter(Boolean) };
}

it("tries the Chromium install again once, then fails the step", () => {
  expect(runInstall([1, 0])).toEqual({ status: 0, calls: Array(2).fill("exec playwright install --only-shell chromium") });
  expect(runInstall([1, 1]).status).toBe(1);
  expect(runInstall([0]).calls).toHaveLength(1);
});
