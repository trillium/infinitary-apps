# A task branch with a pull request runs the branch check once

- Status: kept (compared with upstream main a5f3b9c006)
- Commits: none yet
- Upstream change: none
- Present in the tree: `.github/workflows/ci.yml` `release-notes/changes/ci-pull-request-only.json`

## What

When the repository variable `CI_PULL_REQUEST_ONLY` is `true`, a push of an `inf/**` or `fm/task-*` branch starts none of `ci.yml`'s jobs, so a change whose pull request opens runs the branch check once, from the pull request. Unset, or any other value, keeps upstream's behavior. A manual request is unaffected.

The edit to `ci.yml` is one clause on the six jobs a push starts.

## Why

A push runs under `refs/heads/...` and its pull request under `refs/pull/N/merge`, so the concurrency group `ci-${{ github.ref }}` never matched and each version ran twice. The pull request's run is the one the host reads for a merge, since it keeps only `pull_request` runs.

## What it gives up

The journeys list, its journeys and the hold status "Journeys the change requests" come only from the push run (a pull request's run has no journeys-list job). With the variable on, a branch gets none of them from its pull request.

## Where it lives

.github/workflows/ci.yml, docs/testing.md ("A pushed branch")
