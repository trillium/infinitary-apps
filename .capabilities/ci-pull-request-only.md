# A task branch with a pull request runs the branch check once

- Status: kept (compared with upstream main a5f3b9c006)
- Commits: `cedd1e682` `19c20641d`
- Upstream change: none
- Present in the tree: `.github/workflows/ci.yml` `.github/workflows/share-page.yml` `.github/workflows/docs-site.yml` `tests/unit-repeats-workflow.test.ts` `scripts/checks-mode.ts` `docs/testing.md` `docs/card-links.md` `docs/docs-site.md` `release-notes/changes/ci-pull-request-only.json` `release-notes/changes/ci-pull-request-only-share-and-docs.json` `scripts/journey-status.ts` `tests/journey-status-git.test.ts` `tests/ci-pull-request-only-journeys-hold.test.ts` `release-notes/changes/ci-pull-request-only-journeys-hold.json`

## What

When the repository variable `CI_PULL_REQUEST_ONLY` is `true`, a push of an `inf/**` or `fm/task-*` branch starts only `journeys-list` and the journeys it lists; the code checks, the tests a change reaches, the browser tests and the build skip, and the pull request runs them once. The shared card page's `browsers` job (`share-page.yml`) and the docs site's `build-and-check` job (`docs-site.yml`) skip a push the same way. Unset, or any other value, keeps upstream's behavior. A manual request of `ci.yml` is unaffected; `share-page.yml` and `docs-site.yml` take no manual request, so these two checks cannot be started by hand. The variable is set on the fork's repository. A branch with no pull request gets none of these checks.

On such a push, `journeys-list`'s step posts "Journeys the change requests" pending on the pushed commit, linking the push run, when it names journeys with no proof yet, and `hold-for-journeys` posts it failed, linking the run, when the journeys list or the journeys call failed or was cancelled, beside upstream's failed status after journeys that passed without proving the list. A rerun whose list names no journeys at a version an earlier attempt held posts it success. Unset, or any other value, posts none of these.

## Why

A push runs under `refs/heads/...` and its pull request under `refs/pull/N/merge`, so the concurrency group `ci-${{ github.ref }}` never matched and each version ran twice. The host keeps only `pull_request` check runs for a merge, so the pull request's run is the one kept.

`journeys-list`, the journeys and the "Journeys the change requests" status exist only in the push run and no pull request run has them; that status is the push run's one path into the merge reading, so the captain chose to keep that job on a push.

Upstream posts that status only at the push run's end, and posts nothing after a failed job, which holds an upstream branch's own reading. A pull request's reading keeps none of the push run's jobs, so until the run's last job it read green on the pull request's own checks while the push's journeys were still queued or running, and after failed journeys or a failed list it read green for good: pull request #329 at 47b8294f12 was held only by a pending status posted by hand on its push run 51513330473. Upstream chose failed over pending so a waiting crewmate's wake is not held to the check watch's two-hour bound; here the pending status lasts only until the push run's last job replaces it. A run cancelled whole, by a newer push, a cancel by hand or a request of `ci.yml` on the same branch (the same `ci-${{ github.ref }}` group), skips that job and leaves the status pending until a rerun or a new push, so the merge stays held and a waiting crewmate's wake waits for the two-hour bound; posting failed after a cancelled run too would take one more light job that delays each superseding push's run.

## For the merge

The edit is one clause on five upstream `if:` lines in `ci.yml` (`code-checks`, `reached-tests`, `browser-tests`, `reached-tests-parts`, `build`) plus a comment above the `push:` trigger, and one job-level `if:` each on `browsers` in `share-page.yml` and `build-and-check` in `docs-site.yml`. A merge of upstream that rewrites those lines must keep the clause; `tests/unit-repeats-workflow.test.ts` evaluates the jobs' conditions for a push with the variable on, unset and set to another value, and for a pull request, and fails when one is lost.

With the variable on, a push skips `code-checks`, so `cancel-journeys` never cancels a branch's journeys and `hold-for-journeys` no longer waits on the push's code checks; the pull request's run holds those.

Two more fork lines no test guards: the `PULL_REQUEST_CHECKS` string in `scripts/checks-mode.ts`, which names "Pull request · Code checks (Linux)" beside the push's check, and the three lines in `docs/testing.md`'s "What a task branch requests" that begin "With `CI_PULL_REQUEST_ONLY` on", one after the `cancel-journeys` sentence, one after the `hold-for-journeys` sentence and one after the sentence beginning "It is failed rather than pending", and the sentence beginning "The same variable also skips" under "A pushed branch". The sentences in `docs/card-links.md` and `docs/docs-site.md` that begin "With the repository variable `CI_PULL_REQUEST_ONLY`" are not guarded either. A merge of upstream that takes its version of any of these files must put them back.

The journeys hold adds fork lines to two upstream files. In `ci.yml`: the `HOLD_PENDING` line in `journeys-list`'s "Journeys the change requests" step, the clause after `||` in `hold-for-journeys`' `if:`, and in its script the `LIST` and `CALL` lines, the `head` fallback to `context.sha` and the `unfinished` words and link. In `scripts/journey-status.ts`: `runLink`, `holdPending` and its two branches, the pending post and the success after an empty list, and `post`'s `pending` state. `tests/ci-pull-request-only-journeys-hold.test.ts` evaluates the hold's condition and runs its script with the variable on, unset and set to another value, and the last describe in `tests/journey-status-git.test.ts` runs the script with and without `HOLD_PENDING`; each fails when its lines are lost.

A branch read before its pull request opens shows the push run's skipped jobs, which the host reads as finished and not blocking.

## Where it lives

.github/workflows/ci.yml (with the journeys hold in `journeys-list` and `hold-for-journeys`), scripts/journey-status.ts (`HOLD_PENDING`), .github/workflows/share-page.yml (`browsers`), .github/workflows/docs-site.yml (`build-and-check`), scripts/checks-mode.ts (`PULL_REQUEST_CHECKS`), docs/testing.md ("A pushed branch" and "What a task branch requests"), docs/card-links.md and docs/docs-site.md (the page that owns each check)
