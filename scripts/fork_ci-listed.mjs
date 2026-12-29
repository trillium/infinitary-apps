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
 * GitHub starts no `pull_request` run while a pull request conflicts with its
 * base, so each read also asks GitHub whether the version merges, until it
 * knows: a version it reads as conflicting fails at once, saying to rebase,
 * instead of waiting out the limit for a run that never comes. A commit whose
 * message asks to skip ci gets no run either, and the wait reads no commit
 * messages, so any other version that lists no run fails at the limit.
 * Either failure keeps holding the version.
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
 * What GitHub's reading of the pull request says about the event's version:
 * "conflicts" once GitHub has worked out that it does not merge into its
 * base, "merges" once it has worked out that it does, and "unknown" while
 * GitHub is still working it out (`mergeable` null) or when the reading is
 * of a newer push than the event's, which says nothing about this version.
 */
function mergeabilityAt(reading, head) {
  if (reading?.head?.sha !== head) return "unknown";
  if (reading.mergeable === false) return "conflicts";
  if (reading.mergeable === true) return "merges";
  return "unknown";
}

/**
 * Reads ci's runs at the event's version every `intervalMs` until one is
 * listed, which passes the job, or until `limitMs` has passed, which fails
 * it. Until GitHub knows whether the version merges, each read also reads
 * the pull request, after the runs, so a listed run passes even a version
 * that conflicts; a conflict fails the job at once. A read GitHub refuses or
 * drops is read again, since one failed read says nothing about whether the
 * run exists or the version merges.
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
  let mergeability = "unknown";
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
    if (mergeability === "unknown") {
      try {
        const { data: reading } = await github.rest.pulls.get({
          owner,
          repo,
          pull_number: pull.number,
        });
        mergeability = mergeabilityAt(reading, head);
        if (mergeability === "conflicts") {
          const base = reading.base?.ref ?? pull.base?.ref ?? "its base";
          core.setFailed(
            `Pull request #${pull.number} conflicts with ${base} at ${head} (GitHub reads its mergeable_state as ${reading.mergeable_state}), and GitHub starts no pull_request run while a pull request conflicts with its base, so ${workflow} will not run at this version and it keeps holding.` +
              ` Rebase ${pull.head.ref} onto ${base} and push; the new version runs this check again.`,
          );
          return "conflicts";
        }
      } catch (caught) {
        const refused = caught instanceof Error ? caught.message : String(caught);
        core.warning(`Read ${read} of pull request #${pull.number} failed: ${refused}`);
      }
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
