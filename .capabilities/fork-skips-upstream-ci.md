# The fork runs none of upstream's Android or Windows CI

- Status: kept (compared with upstream main 89478f18fb)
- Commits: `7f3c2aae6` `c9957b0a8`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `.github/workflows/android.yml` `tests/fork-skipped-ci.test.ts` `docs/testing.md` `.capabilities/upstream-sync.md` `release-notes/changes/fork-skips-upstream-ci.json`

## What

On the fork, `trillium/infinitary-apps`, no job of `android.yml` starts: a task's Android request, a play listing request and a call from a batch or a release all read every job skipped. In `infinitary-labs/infinitary-apps` and every other repository each job starts as upstream wrote it.

Two upstream workflows are disabled in the fork's Actions settings: `android-cache.yml` (workflow 447654884), which fills the Android check's caches from main, and `check-images.yml` (workflow 466176907), which fills the Linux package checks' and Android emulator journeys' images. `check-images.yml` is not in the fork yet: its path was registered from a scratch branch, since deleted, and disabled, so the upstream merge that brings it starts no run of it.

`ci.yml`'s `windows-tests` job, which upstream added after the commit the fork carries (c6e78e76da), skips on the fork once the merge that brings it puts the same clause on its `if:` line.

The nine upstream-only workflows disabled earlier (failed-checks, contributor-stop, unplaced-jobs, batch-pull-request, contributors, app-store-watch, test-times, waiting-on-author and triage-mark) stay disabled.

Four upstream workflows reach the fork with the v0.8.23 merge and are disabled in its Actions settings as soon as they are on main, before their first scheduled run: `phone-daily.yml` and `phone-daily-result.yml`, upstream's daily run of every phone part on every device, Android's included, and `intake-shadow.yml` and `intake-lab.yml`, upstream's outside intake on GitHub, which reads issues with a Claude plan token the fork does not hold. `ended-requests.yml` runs as upstream wrote it.

Six more reach it with the v0.8.24 merge and are disabled the same way, as soon as they are on main: `missing-basics.yml`, `outside-review.yml`, `outside-start.yml`, `whose-turn.yml`, `intake-closing.yml` and `intake-thank-yous.yml`, upstream's own scheduled reading of outside issues and pull requests, up to four times an hour each. `cut-second-look.yml`, which that merge also brings, starts only when someone asks for it, so it stays enabled.

Two reach it with the v0.8.25 merge and are disabled the same way: `android-soak.yml`, upstream's hourly look at its Android build on Google Play, and `contributors-mac.yml`, the Mac half of `contributors.yml`. Every job of both skips on the fork as upstream wrote it, so an enabled one only lists skipped runs.

The Linux journeys, contributor-agreement, careful-review-check and check-file-flag run as before.

## Why

The fork builds and tests the captain's changes for the iPhone only, and for no Windows: these are upstream's checks, which the fork does not need ("When we maintain things for ourselves, we do not need to handle their CI that is irrelevant to us"). Keeping the fork's lines in upstream's files is the cost of that, and they stay out of every upstream contribution.

Before this, `android-cache.yml` ran on each main push that touched Gradle and once a week, and fork tasks requested `android.yml` 109 times; each run took hosted Ubuntu places among the 20 GitHub gives the fork, where its Mac jobs wait too.

## For the merge

The edit is one clause, `github.repository != 'trillium/infinitary-apps' && `, at the front of six upstream `if:` lines in `android.yml`: `replace-older-request`, `play-pictures`, `checks`, `release-launch`, `request` and, from v0.8.24, `older-android`. `journeys` needs `request` and skips behind it. A merge that rewrites those lines keeps the clause, and a new `android.yml` job gets it too: `tests/fork-skipped-ci.test.ts` fails when an `android.yml` job neither begins with the clause nor needs a job that does, and when a request or call it evaluates starts any job on the fork.

The merge that brings `ci.yml`'s `windows-tests` job puts the same clause at the front of its `if:` line. `tests/fork-skipped-ci.test.ts` fails until it does, and for any other `ci.yml` job that calls `android.yml`, `windows.yml` or `wsl.yml` or runs on Windows.

Before merging upstream, read the state of each workflow above (upstream-sync.md, step 7); each reads `disabled_manually`. `check-images.yml`'s push trigger lists its own file, so the merge's push starts a run of it at once unless its path is still disabled: one that reads anything else is disabled before the merge lands, or, if the merge landed first, as soon as the file is on main, and the run that push started is cancelled.

In `docs/testing.md`, "The Android check on request" has this change's line beginning "In the fork, `trillium/infinitary-apps`", and the Android row of "What a task branch requests" ends its first cell with "in the fork, none"; a merge that takes upstream's version of either puts it back.

An upstream pull request leaves all of these lines as upstream has them.

## Turning it back

Enable a workflow with `PUT repos/trillium/infinitary-apps/actions/workflows/<id>/enable`, using the ids above. Remove the clause from the six `android.yml` lines to run the Android check on the fork again.

## Where it lives

.github/workflows/android.yml (the six `if:` lines), tests/fork-skipped-ci.test.ts, docs/testing.md ("The Android check on request" and the Android row of "What a task branch requests"), .capabilities/upstream-sync.md (step 7, which reads the disabled workflows before a merge), release-notes/changes/fork-skips-upstream-ci.json; the workflows' state lives in the fork's Actions settings.
