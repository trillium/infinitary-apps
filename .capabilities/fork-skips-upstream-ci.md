# The fork runs none of upstream's Android or Windows CI

- Status: kept (compared with upstream main 89478f18fb)
- Commits: `7f3c2aae6`
- Upstream change: none
- Present in the tree: `.github/workflows/android.yml` `.github/workflows/ci.yml` (the windows-tests job) `tests/fork-skipped-ci.test.ts` `docs/testing.md` `.capabilities/upstream-sync.md` `release-notes/changes/fork-skips-upstream-ci.json`

## What

On the fork, `trillium/infinitary-apps`, no job of `android.yml` starts: a task's Android request, a play listing request and a call from a batch or a release all read every job skipped. In `infinitary-labs/infinitary-apps` and every other repository each job starts as upstream wrote it.

Two upstream workflows are disabled in the fork's Actions settings: `android-cache.yml` (workflow 447654884), which fills the Android check's caches from main, and `check-images.yml` (workflow 466176907), which fills the Linux package checks' and Android emulator journeys' images. `check-images.yml` is not in the fork yet: its path was registered from a scratch branch, since deleted, and disabled, so the upstream merge that brings it starts no run of it.

`ci.yml`'s `windows-tests` job, which upstream added (c6e78e76da), also skips on the fork: its `if:` line carries the same clause, and a later merge keeps it.

The nine upstream-only workflows disabled earlier (failed-checks, contributor-stop, unplaced-jobs, batch-pull-request, contributors, app-store-watch, test-times, waiting-on-author and triage-mark) stay disabled. The Linux journeys, contributor-agreement, careful-review-check and check-file-flag run as before.

Five upstream workflows that serve the outside intake and the listing registry skip on the fork too: `intake-shadow.yml`, `intake-lab.yml`, `intake-handoff.yml`, `registry.yml` and `registry-upkeep.yml`. Each of their jobs begins its `if:` with `github.repository != 'trillium/infinitary-apps'`, so a run starts and every job reads skipped. They cannot be disabled in the Actions settings before the merge, because GitHub lists a workflow only once it is on the default branch, so the clause is the guard instead.

## Why

The fork builds and tests the captain's changes for the iPhone only, and for no Windows: these are upstream's checks, which the fork does not need ("When we maintain things for ourselves, we do not need to handle their CI that is irrelevant to us"). Keeping the fork's lines in upstream's files is the cost of that, and they stay out of every upstream contribution.

Before this, `android-cache.yml` ran on each main push that touched Gradle and once a week, and fork tasks requested `android.yml` 109 times; each run took hosted Ubuntu places among the 20 GitHub gives the fork, where its Mac jobs wait too.

## For the merge

The edit is one clause, `github.repository != 'trillium/infinitary-apps' && `, at the front of five upstream `if:` lines in `android.yml`: `replace-older-request`, `play-pictures`, `checks`, `release-launch` and `request`. `journeys` needs `request` and skips behind it. A merge that rewrites those lines keeps the clause, and a new `android.yml` job gets it too: `tests/fork-skipped-ci.test.ts` fails when an `android.yml` job neither begins with the clause nor needs a job that does, and when a request or call it evaluates starts any job on the fork.

`ci.yml`'s `windows-tests` job carries the same clause at the front of its `if:` line, and a merge that rewrites that line keeps it. `tests/fork-skipped-ci.test.ts` fails when it does not, and for any other `ci.yml` job that calls `android.yml`, `windows.yml` or `wsl.yml` or runs on Windows.

Before merging upstream, read the state of each workflow above (upstream-sync.md, step 7); each reads `disabled_manually`. `check-images.yml`'s push trigger lists its own file, so the merge's push starts a run of it at once unless its path is still disabled: one that reads anything else is disabled before the merge lands, or, if the merge landed first, as soon as the file is on main, and the run that push started is cancelled.

In `docs/testing.md`, "The Android check on request" has this change's line beginning "In the fork, `trillium/infinitary-apps`", and the Android row of "What a task branch requests" ends its first cell with "in the fork, none"; a merge that takes upstream's version of either puts it back.

An upstream pull request leaves all of these lines as upstream has them.

## Turning it back

Enable a workflow with `PUT repos/trillium/infinitary-apps/actions/workflows/<id>/enable`, using the ids above. Remove the clause from the five `android.yml` lines, and from the `windows-tests` line in `ci.yml`, to run those checks on the fork again.

## Where it lives

.github/workflows/android.yml (the five `if:` lines), .github/workflows/ci.yml (the `windows-tests` `if:` line), tests/fork-skipped-ci.test.ts, docs/testing.md ("The Android check on request" and the Android row of "What a task branch requests"), .capabilities/upstream-sync.md (step 7, which reads the disabled workflows before a merge), release-notes/changes/fork-skips-upstream-ci.json; the workflows' state lives in the fork's Actions settings.
