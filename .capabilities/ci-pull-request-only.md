# A task branch with a pull request runs the branch check once

- Status: kept (compared with upstream main a5f3b9c006)
- Commits: `cedd1e682` `19c20641d` `3d5000779`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `.github/workflows/ci.yml` `.github/workflows/share-page.yml` `.github/workflows/docs-site.yml` `tests/unit-repeats-workflow.test.ts` `scripts/checks-mode.ts` `docs/testing.md` `docs/card-links.md` `docs/docs-site.md` `release-notes/changes/ci-pull-request-only.json` `release-notes/changes/ci-pull-request-only-share-and-docs.json`

## What

When the repository variable `CI_PULL_REQUEST_ONLY` is `true`, a push of an `inf/**` or `fm/task-*` branch starts only `journeys-list` and the journeys it lists; the code checks, the tests a change reaches, the browser tests and the build skip, and the pull request runs them once. The shared card page's `browsers` job (`share-page.yml`) and the docs site's `build-and-check` job (`docs-site.yml`) skip a push the same way. Unset, or any other value, keeps upstream's behavior. A manual request of `ci.yml` is unaffected; `share-page.yml` and `docs-site.yml` take no manual request, so these two checks cannot be started by hand. The variable is set on the fork's repository. A branch with no pull request gets none of these checks.

## Why

A push runs under `refs/heads/...` and its pull request under `refs/pull/N/merge`, so the concurrency group `ci-${{ github.ref }}` never matched and each version ran twice. The host keeps only `pull_request` check runs for a merge, so the pull request's run is the one kept.

`journeys-list`, the journeys and the "Journeys the change requests" status exist only in the push run and no pull request run has them; that status is the push run's one path into the merge reading, so the captain chose to keep that job on a push.

## For the merge

The edit is one clause on seven upstream `if:` lines in `ci.yml` (`code-checks`, `reached-tests`, `browser-tests`, `reached-tests-parts`, `reached-tests-later-parts`, `reached-tests-wide-parts`, `build`), the same clause on the push-only jobs `linux-secrets`, `share-page`, `docs-site` and `worker-environments`, plus a comment above the `push:` trigger, and one job-level `if:` each on `browsers` in `share-page.yml` and `build-and-check` in `docs-site.yml`. A merge of upstream that rewrites those lines must keep the clause; `tests/unit-repeats-workflow.test.ts` evaluates the jobs' conditions for a push with the variable on, unset and set to another value, and for a pull request, and fails when one is lost.

With the variable on, a push skips `code-checks`, so `cancel-journeys` never cancels a branch's journeys and `hold-for-journeys` no longer waits on the push's code checks; the pull request's run holds those.

Two more fork lines no test guards: the `PULL_REQUEST_CHECKS` string in `scripts/checks-mode.ts`, which names "Pull request · Code checks (Linux)" beside the push's check, and the two lines in `docs/testing.md`'s "What a task branch requests" that begin "With `CI_PULL_REQUEST_ONLY` on", one after the `cancel-journeys` sentence and one after the `hold-for-journeys` sentence, and the sentence beginning "The same variable also skips" under "A pushed branch". The sentences in `docs/card-links.md` and `docs/docs-site.md` that begin "With the repository variable `CI_PULL_REQUEST_ONLY`" are not guarded either. A merge of upstream that takes its version of any of these files must put them back.

A branch read before its pull request opens shows the push run's skipped jobs, which the host reads as finished and not blocking.

## Where it lives

.github/workflows/ci.yml, .github/workflows/share-page.yml (`browsers`), .github/workflows/docs-site.yml (`build-and-check`), scripts/checks-mode.ts (`PULL_REQUEST_CHECKS`), docs/testing.md ("A pushed branch" and "What a task branch requests"), docs/card-links.md and docs/docs-site.md (the page that owns each check)
