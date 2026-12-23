# A task branch with a pull request runs the branch check once

- Status: kept (compared with upstream main a5f3b9c006)
- Commits: `cedd1e682`
- Upstream change: none
- Present in the tree: `.github/workflows/ci.yml` `tests/unit-repeats-workflow.test.ts` `scripts/checks-mode.ts` `docs/testing.md` `release-notes/changes/ci-pull-request-only.json`

## What

When the repository variable `CI_PULL_REQUEST_ONLY` is `true`, a push of an `inf/**` or `fm/task-*` branch starts only `journeys-list` and the journeys it lists; the code checks, the tests a change reaches, the browser tests and the build skip, and the pull request runs them once. Unset, or any other value, keeps upstream's behavior. A manual request is unaffected. The variable is set on the fork's repository.

## Why

A push runs under `refs/heads/...` and its pull request under `refs/pull/N/merge`, so the concurrency group `ci-${{ github.ref }}` never matched and each version ran twice. The host keeps only `pull_request` check runs for a merge, so the pull request's run is the one kept.

`journeys-list`, the journeys and the "Journeys the change requests" status exist only in the push run and no pull request run has them; that status is the push run's one path into the merge reading, so the captain chose to keep that job on a push.

## For the merge

The edit is one clause on five upstream `if:` lines (`code-checks`, `reached-tests`, `browser-tests`, `reached-tests-parts`, `build`) plus a comment above the `push:` trigger. A merge of upstream that rewrites those lines must keep the clause; `tests/unit-repeats-workflow.test.ts` evaluates the jobs' conditions for a push with the variable on and fails when it is lost.

With the variable on, a push skips `code-checks`, so `cancel-journeys` never cancels a branch's journeys and `hold-for-journeys` no longer waits on the push's code checks; the pull request's run holds those.

Two more fork lines no test guards: the `PULL_REQUEST_CHECKS` string in `scripts/checks-mode.ts`, which names "Pull request · Code checks (Linux)" beside the push's check, and the two lines in `docs/testing.md`'s "What a task branch requests" that begin "With `CI_PULL_REQUEST_ONLY` on", one after the `cancel-journeys` sentence and one after the `hold-for-journeys` sentence. A merge of upstream that takes its version of either file must put them back.

A branch read before its pull request opens shows the push run's skipped jobs, which the host reads as finished and not blocking.

## Where it lives

.github/workflows/ci.yml, scripts/checks-mode.ts (`PULL_REQUEST_CHECKS`), docs/testing.md ("A pushed branch" and "What a task branch requests")
