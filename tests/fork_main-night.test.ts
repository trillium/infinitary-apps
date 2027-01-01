import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hostEnv } from "../src/core/hostEnv";
import { runJobNames } from "./helpers/ciJobNames";
import {
  loadYamlFile,
  root,
  type WorkflowStep as Step,
  workflowString,
} from "./helpers/releaseWorkflows";

// The fork's night (.capabilities/fork-ci-and-test-gates.md, "The fork's
// nightly main check"): a fork's pushes to main start no full check, and
// fork-main-night.yml dispatches main.yml once a night, unless main has not
// moved since its last finished run. The decision is the night's own shell
// script, run here against a stand-in gh that answers from recorded JSON.
describe("the fork's nightly main check", () => {
  const sha = "7c1e9a4b2d3f5061728394a5b6c7d8e9f0a1b2c3";

  // A push's sort would call a full check: its outputs read the same in both
  // owners' runs, so only the owner and the skipped sort differ.
  const sortOutputs = { kind: "full", lanes: "[]", startup: "false", batch: "", pull: "" };
  const findOutputs = { alphas: "[]", waited: "false" };

  it("starts nothing for a fork's push to main, and the full check for infinitary-labs' push", () => {
    const fork = runJobNames("main.yml", {
      github: { event_name: "push", repository_owner: "trillium", sha },
      // A skipped sort skips every job that reads its outputs.
      needs: { find: { outputs: findOutputs }, sort: { result: "skipped", outputs: sortOutputs } },
    });
    expect(fork).toEqual([]);
    const labs = runJobNames("main.yml", {
      github: { event_name: "push", repository_owner: "infinitary-labs", sha },
      needs: {
        find: { outputs: findOutputs },
        sort: { result: "success", outputs: sortOutputs },
      },
    });
    expect(labs.some((name) => name === "Main push · Compare with checked batches")).toBe(true);
    expect(labs.some((name) => name.startsWith("Main push · Desktop checks / "))).toBe(true);
    expect(labs.some((name) => name.startsWith("Main push · Linux startup / "))).toBe(true);
  });

  it("runs a fork's dispatched main check as the full check's lanes, with no alpha cut", () => {
    const dispatched = runJobNames("main.yml", {
      github: { event_name: "workflow_dispatch", repository_owner: "trillium", sha },
      needs: { find: { outputs: findOutputs }, sort: { result: "success", outputs: sortOutputs } },
    });
    // The sort is not handed in as given: its own condition must hold for the
    // dispatch, so a guard that lost its event clause drops Compare here.
    expect(dispatched).toContain("Manual request · Compare with checked batches");
    expect(dispatched.some((name) => name.startsWith("Manual request · Alpha cut wait"))).toBe(
      true,
    );
    expect(dispatched.some((name) => name.startsWith("Manual request · Desktop checks / "))).toBe(
      true,
    );
    expect(dispatched.some((name) => name.startsWith("Manual request · Linux startup / "))).toBe(
      true,
    );
    expect(dispatched.some((name) => name.includes("Start the alpha cut"))).toBe(false);
  });

  it("starts the night at an hour outside ultra's 1 to 6:30 AM hold, in both Pacific offsets", () => {
    const night = loadYamlFile(".github/workflows/fork-main-night.yml") as {
      on: { schedule: { cron: string }[] };
    };
    const [minute, hour] = night.on.schedule[0]!.cron.split(" ");
    // UTC to Pacific: standard time is UTC-8, daylight time UTC-7.
    for (const offset of [8, 7]) {
      const pacific = ((Number(hour) - offset + 24) % 24) + Number(minute) / 60;
      expect(pacific < 1 || pacific >= 6.5).toBe(true);
    }
  });

  /**
   * The night's own script, run with a stand-in gh: branches/main answers the
   * head sha, the runs list answers the finished runs (real jq applies each
   * --jq), and a dispatch is recorded and not sent. `sent` keeps each call's
   * words apart, as gh gets them; `recorded` joins them to read.
   */
  function nightWith(mainSha: string, runs: { conclusion: string; head_sha: string }[]) {
    const dir = mkdtempSync(join(tmpdir(), "fork-night-"));
    try {
      const calls = join(dir, "calls.txt");
      const branch = join(dir, "branch.json");
      const list = join(dir, "runs.json");
      writeFileSync(branch, JSON.stringify({ commit: { sha: mainSha } }));
      writeFileSync(list, JSON.stringify({ workflow_runs: runs }));
      writeFileSync(
        join(dir, "gh"),
        [
          "#!/bin/sh",
          `{ printf '%s\\037' "$@"; echo; } >> "${calls}"`,
          'if [ "$1" = "workflow" ]; then exit 0; fi',
          "source=" + `"${list}"`,
          'case "$2" in *branches/main*) source=' + `"${branch}"` + ";; esac",
          'filter=""; while [ $# -gt 0 ]; do [ "$1" = "--jq" ] && filter="$2"; shift; done',
          'if [ -n "$filter" ]; then jq -r "$filter" "$source"; else cat "$source"; fi',
        ].join("\n"),
        { mode: 0o755 },
      );
      const night = loadYamlFile(".github/workflows/fork-main-night.yml") as {
        jobs: Record<string, { steps: { run?: string }[] }>;
      };
      const script = night.jobs.night?.steps.find((step) => step.run)?.run ?? "";
      // The bash on PATH may be a wrapper that resets PATH; /bin/bash keeps the stand-in gh first.
      const result = spawnSync("/bin/bash", ["-e", "-c", script], {
        env: {
          PATH: `${dir}:${process.env.PATH ?? ""}`,
          REPO: "trillium/infinitary-apps",
          GH_TOKEN: "stand-in",
        },
        encoding: "utf8",
      });
      const sent = readFileSync(calls, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((call) => call.split("\x1f").slice(0, -1));
      const recorded = sent.map((words) => words.join(" "));
      return { status: result.status, out: result.stdout, sent, recorded };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("dispatches main's full check, the shared card page and the Linux journeys once when main moved since its last finished run", () => {
    // A skipped run of a fork push is on main's sha but finished nothing.
    const moved = nightWith("bbbb", [
      { conclusion: "skipped", head_sha: "bbbb" },
      { conclusion: "success", head_sha: "aaaa" },
    ]);
    expect(moved.status).toBe(0);
    expect(moved.recorded).toEqual([
      "api repos/trillium/infinitary-apps/branches/main --jq .commit.sha",
      expect.stringContaining("api repos/trillium/infinitary-apps/actions/workflows/main.yml/runs"),
      "workflow run main.yml --repo trillium/infinitary-apps --ref main",
      "workflow run share-page.yml --repo trillium/infinitary-apps --ref main",
      expect.stringContaining(
        "workflow run source-journeys.yml --repo trillium/infinitary-apps --ref main",
      ),
    ]);
  });

  // FORK-2287: main.yml skips every Linux app journey, so the night asks for
  // them all. Each journeys job refuses a full request whose commit, task or
  // reason it cannot take, which would leave the night as red as a broken app.
  it("asks for every Linux app journey in a request the journeys workflow takes", () => {
    const journeys = loadYamlFile(".github/workflows/source-journeys.yml") as {
      on: { workflow_dispatch: { inputs: Record<string, unknown> } };
      jobs: Record<string, { steps: Step[] }>;
    };
    const git = { cwd: root, env: hostEnv(), encoding: "utf8" } as const;
    const head = spawnSync("git", ["rev-parse", "HEAD"], git).stdout.trim();
    const request = nightWith(head, []).sent.find((words) => words.includes("source-journeys.yml"));
    // gh takes one workflow name, then flags that each have one value.
    const flags = request?.slice(3) ?? [];
    const names = flags.filter((_, at) => at % 2 === 0);
    expect(names.join(" ")).toBe("--repo --ref -f -f -f -f");
    const inputs = Object.fromEntries(
      flags.flatMap((word, at) => {
        const cut = word.indexOf("=");
        return flags[at - 1] === "-f" ? [[word.slice(0, cut), word.slice(cut + 1)]] : [];
      }),
    );
    expect(inputs.suite).toBe("full");
    // GitHub refuses a dispatch that names an input the workflow does not declare.
    expect(Object.keys(journeys.on.workflow_dispatch.inputs)).toEqual(
      expect.arrayContaining(Object.keys(inputs)),
    );
    const guard = journeys.jobs["source-desktop"]?.steps.find(
      (step) => step.name === "Record the manual Linux request",
    );
    const dir = mkdtempSync(join(tmpdir(), "fork-night-"));
    try {
      const summary = join(dir, "summary.md");
      const taken = spawnSync("/bin/bash", ["-e", "-c", guard?.run ?? "exit 1"], {
        ...git,
        env: {
          ...hostEnv(),
          GITHUB_STEP_SUMMARY: summary,
          ...Object.fromEntries(
            Object.entries(guard?.env ?? {}).map(([key, value]) => [
              key,
              workflowString(value, { inputs }),
            ]),
          ),
        },
      });
      expect(taken.stdout).toBe("");
      expect(taken.status).toBe(0);
      expect(readFileSync(summary, "utf8")).toContain(`suite=full source=${head} task=`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("skips the night when main has not moved since its last finished run", () => {
    const unmoved = nightWith("bbbb", [
      { conclusion: "failure", head_sha: "bbbb" },
      { conclusion: "skipped", head_sha: "bbbb" },
    ]);
    expect(unmoved.status).toBe(0);
    expect(unmoved.out).toContain("no night");
    expect(unmoved.recorded.some((call) => call.startsWith("workflow run"))).toBe(false);
  });
});
