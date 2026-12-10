# A repeating automation paces itself while its runs are quiet

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `f191f4773`
- Upstream change: none

## What

A repeating automation lengthens its wait while its runs stay quiet and returns to its pace when one is not.

## Why

Quiet automations should not spend runs and allowance.

## Where it lives

src/core/orchestrator/quietPace.ts, src/core/orchestrator/scheduler.ts, src/core/storage/scheduleStore.ts, src/shared/automation.ts, docs/automation.md

## Checked against upstream

Upstream's scheduler.ts shares 1 of 28 of the fork's added lines and has no quiet pacing. Upstream's scheduler commits since the sync point, fb92094fc and df7f49162, do not add pacing.

## For the merge

Keep. Includes a saved-data migration: see docs/saved-data-compatibility.md at the merge.
