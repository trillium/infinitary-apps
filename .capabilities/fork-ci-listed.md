# A pull request's version holds until GitHub lists its ci run

- Status: kept (upstream main a5f3b9c006 has no such check)
- Commits: `915c551f8` `487ea99d9` `9111c9b45`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `.github/workflows/fork_ci-listed.yml` `scripts/fork_ci-listed.mjs` `scripts/fork_ci-listed.d.mts` `tests/fork_ci-listed.test.ts` `tests/release-workflows-runners.test.ts` `tests/ci-job-names.test.ts` `.github/actions-event-policy.json` `docs/testing.md` `docs/public-ci.md` `release-notes/changes/fork-ci-listed.json`

## What

Every version of a pull request on the fork, `trillium/infinitary-apps`, gets one more check, `Pull request · Wait for the ci run`.
It starts on `pull_request_target`, so GitHub lists it with the quick checks the moment a pull request opens, is reopened or gets a push.
It reads `ci.yml`'s runs every 10 seconds and passes once GitHub lists a `pull_request` run at the event's commit, from the pull request's branch; a run of a branch push, or at another commit, does not count.
While it runs, the app reads the version's checks as still running, so no merge goes out; from then on, the ci run's own row holds the version until that run finishes, as it always did.
GitHub starts no `pull_request` run while a pull request conflicts with its base, so until GitHub knows whether the version merges, each read also reads the pull request, after the run list. When GitHub reads the version as conflicting (`mergeable` false), the job fails at once, naming the base and saying to rebase the branch onto it and push, and the version holds as failed; the new version runs the check again.
When GitHub lists no ci run within 15 minutes for any other version, such as one whose commit message asks to skip ci, it fails, and the version holds as failed. Running the job again once the run is listed passes it. A refused pull request read leaves only the 15-minute limit.
It runs on GitHub's hosted `ubuntu-24.04`, checks out only its script from the default branch and reads only run lists and the pull request.

## Why

GitHub lists a pull request's `pull_request` runs, ci's among them, only once it has made the pull request's merge commit, while `pull_request_target` runs list at once.
On the fork the three quick checks (the check-file flag, the Careful review check and the contributor agreement) run on its own Linux runner and finish in seconds, so for up to two minutes a version's listed checks had all finished and the app read it as passed.
Between Dec 22 and Dec 24 GitHub listed ci a median 2 seconds after the quick checks, but 13 of 42 versions waited more than 30 seconds and the longest 116.
Two pull requests merged in that gap: #335 merged 32 seconds before GitHub listed its ci run, and #394's merge was approved 17 seconds before its ci run was listed; that run then failed its browser tests.
A branch rule on main requiring a ci check would hold the merge too, but the app reads a required check that has not reported as one nothing is running for, so the crewmate would be told to read once more and then report a blocker, and the fork ledger's pushes to main would need a way past the rule.
The gap is upstream's too, for any project whose pull request checks include a quick one beside slower `pull_request` runs; the fork does not change the app's reading for it.
Of the job's first 81 runs, 9 failed at the 15-minute limit; #461, #459 and #469 among them conflicted with main, and each failure said GitHub had listed no run rather than saying to rebase.

## For the merge

`.github/actions-event-policy.json` lists `.github/workflows/fork_ci-listed.yml` as a fourth path, since `tests/actions-event-policy.test.ts` holds that file to every workflow that starts on `pull_request_target`; the fork's own Actions policy on GitHub allows every event on every workflow, so the file is the only place that names it. A merge that takes upstream's version of the file puts the line back.
`docs/public-ci.md`, "The pull request event policy", and `docs/testing.md`, "What a pull request runs", each have one sentence beginning "In the fork" that a merge keeping upstream's version puts back.
`tests/fork_ci-listed.test.ts` fails when `ci.yml`'s `pull_request` trigger starts on an event this workflow does not, so a merge that changes ci's events changes this workflow's in the same change.
Two upstream tests that read every workflow carry one fork line each: `tests/release-workflows-runners.test.ts` lists `fork_ci-listed.yml:wait` among the jobs that always run on hosted Ubuntu, and `tests/ci-job-names.test.ts` has a fork-only `Pull request` scenario for it beside the fork ledger's. A merge that takes upstream's version of either puts its line back.
An upstream pull request leaves all of these lines out.

## Turning it back

Delete `.github/workflows/fork_ci-listed.yml`, its script, declarations and test, and its lines in `.github/actions-event-policy.json` and the two workflow tests, or disable the workflow with `PUT repos/trillium/infinitary-apps/actions/workflows/fork_ci-listed.yml/disable`.

## Where it lives

.github/workflows/fork_ci-listed.yml, scripts/fork_ci-listed.mjs and its declarations, tests/fork_ci-listed.test.ts, .github/actions-event-policy.json (one path), tests/release-workflows-runners.test.ts and tests/ci-job-names.test.ts (one entry each), docs/testing.md and docs/public-ci.md (one sentence each), release-notes/changes/fork-ci-listed.json.
