# Fork CI and test gate fixes

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `81fd22ad2` `4e95ac94e` `5de13f60f`
- Upstream change: none

## What

Linux journey jobs install Playwright's headless Chromium, and the Mac-only gate test lists only test files.

`pnpm check:changed` runs its release-notes step again when the branch's commits are not the ones its kept pass read: its pass keeps the commit HEAD was at as a second parent, so a pass that came before the branch's first commit no longer stands for the commit of the same files.

## Why

The fork's CI failed on these without them.

A pass before the first commit skipped the release-notes step, and the run after the commit let that pass stand, so a missing note showed only in the branch check after the push.

## Where it lives

.github/workflows/source-journeys.yml, scripts/unit-reach.ts, tests/mac-unit-gates.test.ts

scripts/rebase-recheck.ts (recordProof, notesRecheck), scripts/check-changed.ts, tests/rebase-recheck.test.ts, docs/testing.md ("After a rebase")

## Checked against upstream

Upstream's source-journeys.yml shares 1 of 7 added lines and unit-reach.ts none; both files changed heavily upstream (7d0baf1fa, 9a9ad14e5).

Upstream main bfa628bf0 has the same check:changed defect: its recordProof keeps only the base and the working copy, and its release-notes step waits before the first commit.

## For the merge

Re-check at the merge: upstream's CI regrouping may already cover Chromium.

check:changed's main block changed upstream (its own hold's payload, `say`); keep the release-notes re-check beside those lines.
