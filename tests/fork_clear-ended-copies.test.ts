import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadYamlFile, root as REPO, workflowValue } from "./helpers/releaseWorkflows.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

// The captain's goal: a cancelled phone request leaves no copy of the project on a self-hosted runner, where two such
// copies of 3.4 GB had filled the disk to 98%.

type Step = { id?: string; name?: string; if?: string; run?: string };
const { jobs } = loadYamlFile(".github/workflows/phone.yml") as {
  jobs: { request: { steps: Step[] } };
};
const steps = jobs.request.steps;
function find(what: string, is: (step: Step) => boolean) {
  const at = steps.findIndex(is);
  const { if: starts = "", run = "" } = steps[at] ?? {};
  if (!starts || !run) throw new Error(`phone.yml's request job has no step that ${what}`);
  return { at, starts, run };
}
const first = find("clears ended copies", (step) => step.id === "clear-ended-copies");
const chooser = find("compares the versions", (step) => step.id === "request-select");
const afterCancel = find(
  "clears a cancelled request's copy",
  (step) => step.name === "Clear this cancelled request's project copy",
);

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    encoding: "utf8",
  }).trim();

/** A project whose message compiler, which a comparison runs in its copy, is still at work when the job is cancelled. */
function project(): { root: string; base: string } {
  const root = scratchDir("fork-ended-copies-project-");
  git(root, "init", "--quiet", "--initial-branch=main");
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, "node_modules"));
  writeFileSync(join(root, ".gitignore"), "node_modules\n");
  writeFileSync(join(root, "package.json"), '{ "type": "module" }\n');
  writeFileSync(
    join(root, "scripts/generate-messages.ts"),
    `import { writeFileSync } from "node:fs";
writeFileSync("compiling", "");
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60_000);
`,
  );
  git(root, "add", "-A");
  git(root, "commit", "--quiet", "-m", "base");
  const base = git(root, "rev-parse", "HEAD");
  git(root, "commit", "--quiet", "--allow-empty", "-m", "change");
  return { root, base };
}

/** The chooser's own comparison of two versions, stopped as a runner stops a cancelled job: every process at once. */
async function comparison(temp: string) {
  const { root, base } = project();
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { phoneVersion } from ${JSON.stringify(join(REPO, "scripts/phone-files.ts"))};
phoneVersion(${JSON.stringify(root)}, ${JSON.stringify(base)}, "HEAD");`,
    ],
    { cwd: root, env: { ...process.env, TMPDIR: temp }, detached: true, stdio: "ignore" },
  );
  const { pid } = child;
  if (pid === undefined) throw new Error("the comparison did not start");
  const ended = once(child, "exit");
  const kill = async () => {
    process.kill(-pid, "SIGKILL");
    await ended;
  };
  try {
    const copy = await vi.waitFor(
      () => {
        const name = copies(temp).find((each) => each.includes(`-${pid}-`));
        if (!name || !existsSync(join(temp, "infinitary-runs", name, "checkout/compiling")))
          throw new Error("the comparison has not made its copy yet");
        return name;
      },
      { timeout: 20_000, interval: 50 },
    );
    return { copy, kill, pid };
  } catch (error) {
    await kill();
    throw error;
  }
}

function copies(temp: string): string[] {
  const runs = join(temp, "infinitary-runs");
  return existsSync(runs) ? readdirSync(runs).toSorted() : [];
}

const clear = (temp: string) =>
  spawnSync("bash", ["-e", "-c", first.run], {
    cwd: REPO,
    env: { ...process.env, TMPDIR: temp },
    encoding: "utf8",
  });

describe("the project copies ended phone comparisons leave on a runner", () => {
  it("are cleared by the next request, which keeps one still being compared and other runs' folders", async () => {
    const temp = scratchDir("fork-ended-copies-");
    const live = await comparison(temp);
    try {
      const cancelled = await comparison(temp);
      await cancelled.kill();
      const halfCleared = `swept-${cancelled.pid}-phonefiles-${cancelled.pid}-KILLED`;
      const testRun = `unit-${cancelled.pid}-KILLED`;
      for (const name of [halfCleared, testRun]) mkdirSync(join(temp, "infinitary-runs", name));
      expect(copies(temp)).toEqual([live.copy, cancelled.copy, halfCleared, testRun].toSorted());

      const ran = clear(temp);

      expect(ran.status, ran.stderr).toBe(0);
      expect(copies(temp)).toEqual([live.copy, testRun].toSorted());
      expect(ran.stdout).toContain(`${cancelled.copy}: process ${cancelled.pid} has ended.`);
    } finally {
      await live.kill();
    }
  }, 60_000);

  it("cost a runner that holds none nothing", () => {
    const ran = clear(scratchDir("fork-ended-copies-none-"));
    expect(ran.status, ran.stderr).toBe(0);
  });

  it("are cleared before a self-hosted request compares, and again once it is cancelled", () => {
    expect(first.at).toBeLessThan(chooser.at);
    expect(afterCancel.at).toBeGreaterThan(chooser.at);
    expect(afterCancel.run).toBe(first.run);

    const starts = (environment: string, evidence_run = "") =>
      workflowValue(first.starts, { inputs: { evidence_run }, runner: { environment } });
    expect(starts("self-hosted")).toBe(true);
    expect(starts("github-hosted")).toBe(false);
    // An evidence request checks nothing out, so there is no script to run.
    expect(starts("self-hosted", "53214343836")).toBe(false);

    const ends = (cancelled: boolean, outcome: string) =>
      workflowValue(
        afterCancel.starts,
        { steps: { "clear-ended-copies": { outcome } } },
        { success: !cancelled, failure: false, always: true, cancelled },
      );
    expect(ends(true, "success")).toBe(true);
    expect(ends(false, "success")).toBe(false);
    expect(ends(true, "skipped")).toBe(false);
  });
});
