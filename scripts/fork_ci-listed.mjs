/**
 * The fork's wait for its ci run (.capabilities/fork-ci-listed.md).
 *
 * GitHub lists a pull request's `pull_request` runs, ci's among them, only
 * once it has made the pull request's merge commit, which took up to two
 * minutes on the fork, while `pull_request_target` runs list at once and the
 * quick ones finish in seconds. A version whose listed checks have all
 * finished reads finished, so the app merged two fork pull requests before
 * their ci run existed (#335 and #394). This job starts with the quick checks
 * and keeps running until GitHub lists a ci run at the event's version, so a
 * reading of that version holds until then; after that, the ci run's own row
 * holds it until the run finishes.
 *
 * GitHub lists no `pull_request` run while a pull request conflicts with its
 * base, or for a commit whose message asks to skip ci, so the wait ends at a
 * limit and fails, which keeps holding the version.
 */

export const CI_WORKFLOW = "ci.yml";
export const LIMIT_MS = 15 * 60_000;
export const INTERVAL_MS = 10_000;

/**
 * The ci run GitHub lists for the pull request's version: a `pull_request`
 * run at its head commit from its head branch and repository. A run at
 * another commit, from another branch, or of another event, such as the
 * branch push's run at the same commit, is not this version's.
 */
export function ciRunFor(runs, pull) {
  const repository = pull.head.repo?.full_name?.toLowerCase();
  return runs.find(
    (run) =>
      run.event === "pull_request" &&
      run.head_sha === pull.head.sha &&
      run.head_branch === pull.head.ref &&
      (!repository ||
        !run.head_repository?.full_name ||
        run.head_repository.full_name.toLowerCase() === repository),
  );
}

/**
 * Reads ci's runs at the event's version every `intervalMs` until one is
 * listed, which passes the job, or until `limitMs` has passed, which fails
 * it. A read GitHub refuses or drops is read again, since one failed read
 * says nothing about whether the run exists.
 */
export async function waitForCiRun({
  github,
  context,
  core,
  workflow = CI_WORKFLOW,
  limitMs = LIMIT_MS,
  intervalMs = INTERVAL_MS,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const pull = context.payload.pull_request;
  if (!pull?.head?.sha) {
    core.setFailed("This event names no pull request, so there is no version to wait for.");
    return "no pull request";
  }
  const { owner, repo } = context.repo;
  const head = pull.head.sha;
  const deadline = now() + limitMs;
  let failure;
  for (let read = 1; ; read++) {
    try {
      const { data } = await github.rest.actions.listWorkflowRuns({
        owner,
        repo,
        workflow_id: workflow,
        event: "pull_request",
        head_sha: head,
        per_page: 100,
      });
      const run = ciRunFor(data.workflow_runs ?? [], pull);
      if (run) {
        core.info(
          `GitHub lists ${workflow} run ${run.id} (${run.status}) at ${head}, found on read ${read}.`,
        );
        return "listed";
      }
      failure = undefined;
    } catch (caught) {
      failure = caught instanceof Error ? caught.message : String(caught);
      core.warning(`Read ${read} of ${workflow}'s runs at ${head} failed: ${failure}`);
    }
    const left = deadline - now();
    if (left <= 0) break;
    await sleep(Math.min(intervalMs, left));
  }
  const minutes = limitMs / 60_000;
  core.setFailed(
    `GitHub listed no ${workflow} pull_request run at ${head} on ${pull.head.ref} within ${minutes} minutes, so this version keeps holding.` +
      (failure ? ` The last read failed: ${failure}.` : "") +
      " GitHub starts no pull_request run while the pull request conflicts with its base, or for a commit whose message asks to skip ci." +
      " Once a ci run is listed at this version, run this job again.",
  );
  return "not listed";
}
