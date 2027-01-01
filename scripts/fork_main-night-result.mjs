/**
 * What the fork's night found on main (docs/testing/fork_main-night-result.md).
 * fork-main-night.yml starts the night's runs and ends;
 * fork_main-night-result.yml reads them here once they ended.
 *
 * A red night fails the reading, and its words are what one task is updated
 * from: each failed test with its job, and the changes merged since the last
 * green night. A job GitHub never placed on a runner ran no test, so it is
 * named apart and no failed test is read from it. So is a job that failed or
 * ended with no test named, such as a typecheck.
 */
import { execFileSync } from "node:child_process";
import { failedTestFiles } from "./batch-failures.mjs";
import { splitLevel } from "./ci-job-names.mjs";
import { unplacedJobs } from "./unplaced-jobs.mjs";

const MAIN = "main.yml";
/** What the night starts beside main.yml, after it. */
const BESIDE = ["share-page.yml", "source-journeys.yml"];
const READING = "fork_main-night-result.yml";
/** Who GitHub says started a run the night dispatched with its own token; a run a person starts is no night's. */
const NIGHT_ACTOR = "github-actions[bot]";

/** Each test a job's log names as failed, once, as its runner printed it. */
function failedTests(log) {
  const tests = new Set();
  failedTestFiles(log, (file, line) => {
    const named = line.trim().replace(/^FAIL\s+/, "").replace(/\s+/g, " ");
    tests.add(named.startsWith("This error originated in") ? `${file} (an error outside its tests)` : named);
  });
  return [...tests];
}

/** A job's own name, without what started it, which every job of a night shares. */
function jobName(job) {
  const own = job.name.split(" / ").at(-1);
  return splitLevel(own)?.purpose ?? own;
}

/** The night main.yml's run `main` began: each workflow's run, or none when the night started none of it. */
function nightOf(main, mains, beside) {
  const next = mains.findLast((run) => run.created_at > main.created_at)?.created_at ?? "9999";
  return [
    { file: MAIN, run: main },
    ...BESIDE.map((file) => ({
      file,
      run: beside[file].findLast((run) => run.created_at >= main.created_at && run.created_at < next),
    })),
  ];
}

const isGreen = (night) => night.every(({ run }) => run?.conclusion === "success");

/** The changes that reached main after `from`, up to `to`, newest first, without those that touch only the fork's records. */
function mergedSince(from, to, workspace) {
  const records = [":(exclude).capabilities", ":(exclude)release-notes"];
  return execFileSync(
    "git",
    ["log", "--first-parent", "--abbrev=11", "--format=- %h %s", `${from}..${to}`, "--", ".", ...records],
    { cwd: workspace, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] },
  )
    .split("\n")
    .filter(Boolean);
}

/** What one run's jobs that neither passed nor skipped say: the ones GitHub never placed, and each other one with its failed tests. */
async function readRun({ github, owner, repo, run }) {
  const { unplaced, others } = await unplacedJobs({ github, owner, repo, runId: run.id, attempt: run.run_attempt });
  const ended = await Promise.all(
    others.map(async (job) => {
      try {
        const { data } = await github.rest.actions.downloadJobLogsForWorkflowRun({ owner, repo, job_id: job.id });
        return { job, tests: failedTests(typeof data === "string" ? data : Buffer.from(data).toString("utf8")), read: true };
      } catch {
        // GitHub can have no log to give, and the job is still named.
        return { job, tests: [], read: false };
      }
    }),
  );
  return { unplaced, ended };
}

/** How a job that names no failed test ended, by its first step that did not pass. */
function endedHow({ job, read }) {
  const step = job.steps?.find(({ conclusion }) => conclusion && conclusion !== "success" && conclusion !== "skipped");
  return `${job.conclusion}${step ? ` at the step "${step.name}"` : ""}${read ? "" : "; its log could not be read"}`;
}

const counted = (count, one) => `${count} ${one}${count === 1 ? "" : "s"}`;

const section = (title, lines) => (lines.length ? ["", title, ...lines] : []);

/**
 * The reading's step. By its schedule it reads the newest night, once every
 * run of it ended and only when no scheduled reading already did; by hand it
 * reads that night, or the one main.yml's run `night` began, whatever was read
 * before.
 */
export async function readNight({ github, context, core, night: asked, workspace }) {
  const { owner, repo } = context.repo;
  const say = async (lines) => {
    core.info(lines.join("\n"));
    await core.summary.addRaw(`${lines.join("\n")}\n`).write();
  };
  const runsOf = async (workflow_id, event) =>
    (await github.rest.actions.listWorkflowRuns({ owner, repo, workflow_id, branch: "main", event, per_page: 100 })).data
      .workflow_runs;
  const started = async (file) =>
    (await runsOf(file, "workflow_dispatch")).filter((run) => run.actor?.login === NIGHT_ACTOR);

  const mains = await started(MAIN);
  const beside = Object.fromEntries(await Promise.all(BESIDE.map(async (file) => [file, await started(file)])));
  const main = asked
    ? (await github.rest.actions.getWorkflowRun({ owner, repo, run_id: Number(asked) })).data
    : mains[0];
  if (!main) return say(["The fork's night has started no check of main yet."]);
  const night = nightOf(main, mains, beside);
  const at = `the night's check of main at ${main.head_sha.slice(0, 11)} (${main.html_url})`;

  const going = night.filter(({ run }) => run && run.status !== "completed");
  if (going.length)
    return say([
      `Not read yet: ${at} is still running.`,
      ...going.map(({ file, run }) => `- ${file}: ${run.status} (${run.html_url})`),
    ]);
  if (context.eventName === "schedule") {
    const ended = night.flatMap(({ run }) => (run ? [run.updated_at] : [])).sort().at(-1);
    const told = (await runsOf(READING, "schedule")).find(
      (run) => run.created_at > ended && (run.conclusion === "success" || run.conclusion === "failure"),
    );
    if (told) return say([`Nothing new: ${told.html_url} already read ${at}.`]);
  }
  if (isGreen(night)) return say([`Every check passed in ${at}.`]);

  const failed = [];
  const unnamed = [];
  const unplaced = [];
  for (const { file, run } of night) {
    if (!run) {
      unnamed.push(`- ${file}: the night started no run of it`);
      continue;
    }
    if (run.conclusion === "success") continue;
    const link = (job) => `${jobName(job)} (${file}, ${job.html_url})`;
    const found = await readRun({ github, owner, repo, run });
    unplaced.push(...found.unplaced.map((job) => `- ${link(job)}`));
    for (const each of found.ended) {
      if (each.tests.length) failed.push({ job: link(each.job), tests: each.tests });
      else unnamed.push(`- ${link(each.job)}: ${endedHow(each)}`);
    }
    if (!found.unplaced.length && !found.ended.length)
      unnamed.push(`- ${file}: the run ended ${run.conclusion} with no job that failed (${run.html_url})`);
  }

  const tests = failed.reduce((sum, each) => sum + each.tests.length, 0);
  const title = [
    tests ? `${counted(tests, "test")} failed` : "No failed test is named",
    ...(unnamed.length ? [`${counted(unnamed.length, "other check")} did not pass`] : []),
    ...(unplaced.length ? [`GitHub never placed ${counted(unplaced.length, "job")}`] : []),
  ].join("; ");

  const before = mains.filter((run) => run.created_at < main.created_at);
  const green = before.find((run) => isGreen(nightOf(run, mains, beside)));
  const since = green ?? before[0];
  let merged = ["No earlier night is on record, so no change is named."];
  if (since) {
    const range = `${since.head_sha.slice(0, 11)}..${main.head_sha.slice(0, 11)}`;
    try {
      const changes = mergedSince(since.head_sha, main.head_sha, workspace);
      merged = [
        green
          ? `Merged since the last green night (${range}, ${since.html_url}):`
          : `No earlier night was green. Merged since the night before (${range}, ${since.html_url}):`,
        ...(changes.length ? changes : ["- none"]),
      ];
    } catch {
      merged = [`The changes merged since ${since.html_url} could not be read: git log --first-parent ${range}`];
    }
  }

  await say([
    `Red: ${at}. ${title}.`,
    ...section(
      "Failed tests, by job:",
      failed.flatMap(({ job, tests: names }) => [`- ${job}`, ...names.map((name) => `  - ${name}`)]),
    ),
    ...section("Did not pass, and no failed test is named:", unnamed),
    ...section("Never placed on a runner by GitHub, so no test ran there and none failed:", unplaced),
    "",
    ...merged,
  ]);
  core.setFailed(`Main's night at ${main.head_sha.slice(0, 11)}: ${title}`);
}
