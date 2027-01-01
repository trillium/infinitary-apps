import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hostEnv } from "../src/core/hostEnv";
import { githubScript, hookedClient, loadYamlFile, root } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

// The ask, from the fork's plan for its nightly check: "A red night updates one task naming the failed tests and the
// merges since the last green night", and a job GitHub never placed on a runner is told apart and names no failed test.
// The night's runs are main.yml's, share-page.yml's and source-journeys.yml's.

type Run = {
  id: number;
  run_attempt: number;
  event: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  created_at: string;
  updated_at: string;
  html_url: string;
  actor: { login: string };
};
type Recorded = {
  /** Each workflow's runs on main, newest first: the fork's first four nights, and two runs a person started. */
  runs: Record<string, Run[]>;
  /** A run of main.yml a merge started, from before the nights. */
  byHand: Record<string, Run>;
  /** Each run's jobs that did not pass, beside one that passed and one that skipped; a job keeps its first step and those that did not pass. */
  jobs: Record<string, { id: number; name: string }[]>;
  /** What GitHub says on each job that ended with no runner. */
  annotations: Record<string, string[]>;
  /** The lines of each failed job's log around the ones that name a test. */
  logs: Record<string, string>;
};
const RECORD = readFileSync(
  new URL("./fixtures/fork_main-night/record.json", import.meta.url),
  "utf8",
);

// The night of 31 December: three Mac journey lanes and the Mac unit tests failed.
const DEC_31 = 52916473582;
// A merge's check of 24 December: one Linux unit group failed, and GitHub placed none of its 17 Mac jobs.
const UNPLACED = 51641820962;
// The Linux app journeys a person started on 30 December: 11 of 16 groups failed.
const JOURNEYS = 52853947912;
const READING = "fork_main-night-result.yml";

const workflow = loadYamlFile(`.github/workflows/${READING}`) as {
  jobs: { read: { steps: { uses?: string; with?: { script?: string } }[] } };
};
const step = workflow.jobs.read.steps.find((each) => each.uses?.includes("github-script@"));

describe("the reading of the fork's night", () => {
  /** A small main: a commit for each night, and what merged between the last two. */
  let main: string;
  let shas: string[];
  let record: Recorded;
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "commit.gpgsign=false", ...args], {
      cwd: main,
      encoding: "utf8",
      env: {
        ...hostEnv(),
        ...Object.fromEntries(
          ["AUTHOR", "COMMITTER"].flatMap((who) => [
            [`GIT_${who}_NAME`, "t"],
            [`GIT_${who}_EMAIL`, "t@example.com"],
          ]),
        ),
      },
    }).trim();
  const commit = (path: string, subject: string) => {
    mkdirSync(dirname(join(main, path)), { recursive: true });
    writeFileSync(join(main, path), subject);
    git("add", "src", ".capabilities");
    git("commit", "-qm", subject);
    return git("rev-parse", "HEAD");
  };

  beforeAll(() => {
    main = scratchDir("fork-night-main-");
    mkdirSync(join(main, ".capabilities"));
    git("init", "-q", "-b", "main");
    // The step loads its scripts from the checkout it reads main's history in.
    symlinkSync(join(root, "scripts"), join(main, "scripts"));
    shas = [
      commit("src/a", "feat(cards): the night of 29 December"),
      commit("src/b", "fix(call): the night of 30 December"),
    ];
    git("checkout", "-qb", "upstream");
    commit("src/c", "feat(upstream): one of the merge's own commits");
    git("checkout", "-q", "main");
    commit("src/d", "feat(accounts): tie models to accounts");
    git("merge", "-q", "--no-ff", "-m", "Merge upstream", "upstream");
    commit(".capabilities/a.md", "docs(fork): name the landed commit");
    shas.push(commit("src/e", "fix(placed): hear a turn that ended elsewhere"));
    shas.push(commit("src/f", "feat(hats): the night of 1 January"));
  });

  beforeEach(() => {
    record = JSON.parse(RECORD) as Recorded;
    for (const [at, run] of (record.runs["main.yml"] ?? []).toReversed().entries())
      run.head_sha = shas[at]!;
  });

  const nightRun = (file: string, created: string) =>
    record.runs[file]!.find((run) => run.created_at.startsWith(created))!;
  /** The Linux journeys as the night of `created` would have started them. */
  const journeysOn = (created: string, change: Partial<Run> = {}) => {
    const journeys = {
      ...record.runs["source-journeys.yml"]!.find((run) => run.id === JOURNEYS)!,
      created_at: `${created}T06:33:00Z`,
      actor: { login: "github-actions[bot]" },
      ...change,
    };
    record.runs["source-journeys.yml"]!.unshift(journeys);
    return journeys;
  };

  /** The workflow's own step, by its schedule unless `night` names a run by hand. */
  async function read(night = "") {
    const said: string[] = [];
    const failed: string[] = [];
    const listed = (params: { workflow_id: string; event: string }) =>
      (record.runs[params.workflow_id] ?? []).filter((run) => run.event === params.event);
    const github = hookedClient({
      rest: {
        actions: {
          listWorkflowRuns: async (params: { workflow_id: string; event: string }) => ({
            data: { workflow_runs: listed(params) },
          }),
          getWorkflowRun: async ({ run_id }: { run_id: number }) => ({
            data: record.byHand[run_id] ?? record.runs["main.yml"]?.find(({ id }) => id === run_id),
          }),
          listJobsForWorkflowRunAttempt: async ({ run_id }: { run_id: number }) => ({
            data: record.jobs[run_id] ?? [],
          }),
          downloadJobLogsForWorkflowRun: async ({ job_id }: { job_id: number }) => {
            const log = record.logs[job_id];
            if (log === undefined) throw Object.assign(new Error("Not Found"), { status: 404 });
            return { data: log };
          },
        },
        checks: {
          listAnnotations: async ({ check_run_id }: { check_run_id: number }) => ({
            data: (record.annotations[check_run_id] ?? []).map((message) => ({ message })),
          }),
        },
      },
      paginate: async <T>(list: (params: T) => Promise<{ data: unknown[] }>, params: T) =>
        (await list(params)).data,
    });
    const core = {
      info: (words: string) => said.push(words),
      setFailed: (words: string) => failed.push(words),
      summary: {
        addRaw: () => core.summary,
        write: async () => undefined,
      },
    };
    await githubScript(String(step?.with?.script), [
      "github",
      "context",
      "core",
      "process",
      "require",
    ])(
      github,
      {
        repo: { owner: "trillium", repo: "infinitary-apps" },
        eventName: night ? "workflow_dispatch" : "schedule",
      },
      core,
      { ...process, env: { ...process.env, GITHUB_WORKSPACE: main, NIGHT: night } },
      createRequire(import.meta.url),
    );
    return { said: said.join("\n"), failed };
  }
  const part = (said: string, title: string) =>
    (said.split(`${title}\n`)[1] ?? "").split("\n\n")[0]!.split("\n");

  it("names each failed test with its job and what merged since the last green night, and fails", async () => {
    nightRun("main.yml", "2026-12-29").conclusion = "success";
    journeysOn("2026-12-29", { conclusion: "success" });
    // The next night's own check passed, but no Linux journeys ran, so it is no green night.
    nightRun("main.yml", "2026-12-30").conclusion = "success";
    journeysOn("2026-12-31", { conclusion: "success" });
    const { said, failed } = await read(String(DEC_31));
    expect(part(said, "Failed tests, by job:")).toEqual([
      `- Desktop journeys (Mac; group 3/13) (main.yml, https://github.com/trillium/infinitary-apps/actions/runs/${DEC_31}/job/163826219515)`,
      "  - [desktop] › tests/e2e/run-command.spec.ts:88:1 › on a Mac, macOS may not pause a run when memory runs out, and its log says so @mac-only",
      `- Replay and package (Mac) (main.yml, https://github.com/trillium/infinitary-apps/actions/runs/${DEC_31}/job/163826219787)`,
      "  - [application] › tests/e2e/macos-privacy.spec.ts:336:1 › a question on a second Mac shows on its task, Stop ends its program there, and Screen Sharing opens the address the home holds @mac-only",
      "  - [application] › tests/e2e/macos-privacy.spec.ts:413:1 › a second Mac nobody is using ends the command macOS holds there, and the task and its crewmate are told why @mac-only",
      `- Unit tests (Mac) (main.yml, https://github.com/trillium/infinitary-apps/actions/runs/${DEC_31}/job/163826219894)`,
      "  - probe src/main/host/chrome/chromeEngine.integration.test.ts > Google Chrome as the task browser's second engine > loses no press, click or key beside a still, on the page or in another site's frame",
      `- Parallel journeys (Mac; group 3/8) (main.yml, https://github.com/trillium/infinitary-apps/actions/runs/${DEC_31}/job/163826219918)`,
      "  - [application] › tests/e2e/run-work.spec.ts:131:1 › on a Mac, macOS may not pause the app running work when memory runs out, and its log says so @mac-only",
      "  - [application] › tests/e2e/whats-new.spec.ts:124:1 › What's new brings the release note back from the Help menu, command search, Settings, Firstmate and a key of its own @mac-only",
    ]);
    // A merge is one change, and the commit that only keeps the fork's ledger is none.
    const merged = said.split("Merged since the last green night (")[1]!.split("\n").slice(1);
    expect(merged.map((line) => line.replace(/^- [0-9a-f]{11} /, ""))).toEqual([
      "fix(placed): hear a turn that ended elsewhere",
      "Merge upstream",
      "feat(accounts): tie models to accounts",
      "fix(call): the night of 30 December",
    ]);
    expect(failed).toEqual([`Main's night at ${shas[2]!.slice(0, 11)}: 6 tests failed`]);
  });

  it("names the jobs GitHub never placed apart, with no failed test in them", async () => {
    const { said, failed } = await read(String(UNPLACED));
    // The group's own three more rounds name the same test again, which is one failed test.
    expect(part(said, "Failed tests, by job:")).toEqual([
      `- Unit tests (Linux; group 1/3) (main.yml, https://github.com/trillium/infinitary-apps/actions/runs/${UNPLACED}/job/159683622563)`,
      "  - pure src/shared/uiActions.test.ts > every action has a command id > gives every contract channel an action id or lists it as no action",
    ]);
    const unplaced = part(
      said,
      "Never placed on a runner by GitHub, so no test ran there and none failed:",
    );
    expect(unplaced).toHaveLength(17);
    expect(unplaced).toContain(
      `- Unit tests (Mac) (main.yml, https://github.com/trillium/infinitary-apps/actions/runs/${UNPLACED}/job/159683624095)`,
    );
    expect(failed[0]).toContain("1 test failed; ");
    expect(failed[0]).toContain("; GitHub never placed 17 jobs");
  });

  it("names no failed test on a night whose only jobs that did not pass were never placed", async () => {
    record.jobs[UNPLACED] = record.jobs[UNPLACED]!.filter(({ id }) => id !== 159683622563);
    const { said, failed } = await read(String(UNPLACED));
    expect(said).not.toContain("Failed tests, by job:");
    expect(failed[0]).toContain("No failed test is named; ");
    expect(failed[0]).toContain("; GitHub never placed 17 jobs");
  });

  it("reads the Linux app journeys the night started as it reads main's own check", async () => {
    nightRun("main.yml", "2027-01-01").conclusion = "success";
    journeysOn("2027-01-01");
    const { said, failed } = await read();
    const named = part(said, "Failed tests, by job:");
    expect(named.filter((line) => line.startsWith("- App journeys (Linux; "))).toHaveLength(11);
    expect(named).toContain(
      "  - [desktop] › tests/e2e/web-view-sign-in.spec.ts:337:1 › the once-more card's Sign in pressed in a phone's browser lands on the computer's row with its sign-in started",
    );
    expect(said).toContain("No earlier night was green. Merged since the night before (");
    expect(failed).toHaveLength(1);
  });

  it("still names a failed job whose log names no test, and a run the night never started", async () => {
    delete record.logs[163826219894];
    const { said } = await read(String(DEC_31));
    expect(part(said, "Did not pass, and no failed test is named:")).toEqual([
      `- Unit tests (Mac) (main.yml, https://github.com/trillium/infinitary-apps/actions/runs/${DEC_31}/job/163826219894): failure at the step "Run set -o pipefail"; its log could not be read`,
      "- source-journeys.yml: the night started no run of it",
    ]);
  });

  it("takes no run a person started for the night's", async () => {
    // Someone started the Linux journeys by hand 16 hours after this night, which started none.
    const { said } = await read(String(nightRun("main.yml", "2026-12-30").id));
    expect(part(said, "Did not pass, and no failed test is named:")).toContain(
      "- source-journeys.yml: the night started no run of it",
    );
  });

  it("waits for every run of the night, then reads the night once", async () => {
    const journeys = journeysOn("2027-01-01", { status: "in_progress", conclusion: null });
    const early = await read();
    expect(early.said).toContain("Not read yet: ");
    expect(early.failed).toEqual([]);

    Object.assign(journeys, {
      status: "completed",
      conclusion: "failure",
      updated_at: "2027-01-01T10:20:00Z",
    });
    // The early reading passed before the night ended, so it told nothing.
    const reading = (created_at: string, conclusion: string) => ({
      ...journeys,
      id: Date.parse(created_at),
      event: "schedule",
      created_at,
      conclusion,
      html_url: `https://github.com/trillium/infinitary-apps/actions/runs/at-${created_at}`,
    });
    record.runs[READING] = [reading("2027-01-01T09:47:00Z", "success")];
    expect((await read()).failed).toHaveLength(1);

    record.runs[READING].unshift(reading("2027-01-01T12:47:00Z", "failure"));
    const again = await read();
    expect(again.said).toContain("Nothing new: ");
    expect(again.failed).toEqual([]);
  });

  it("passes a night whose every run passed", async () => {
    nightRun("main.yml", "2027-01-01").conclusion = "success";
    journeysOn("2027-01-01", { conclusion: "success" });
    const { said, failed } = await read();
    expect(said).toContain("Every check passed in the night's check of main at ");
    expect(failed).toEqual([]);
  });
});
