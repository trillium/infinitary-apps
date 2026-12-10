# Fork CI and test gate fixes

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `81fd22ad2` `4e95ac94e`
- Upstream change: none

## What

Linux journey jobs install Playwright's headless Chromium, and the Mac-only gate test lists only test files.

## Why

The fork's CI failed on these without them.

## Where it lives

.github/workflows/source-journeys.yml, scripts/unit-reach.ts, tests/mac-unit-gates.test.ts

## Checked against upstream

Upstream's source-journeys.yml shares 1 of 7 added lines and unit-reach.ts none; both files changed heavily upstream (7d0baf1fa, 9a9ad14e5).

## For the merge

Re-check at the merge: upstream's CI regrouping may already cover Chromium.
