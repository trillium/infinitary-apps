# A repeating automation paces itself while its runs are quiet

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `f191f4773`
- Upstream change: none

## What

A repeating automation lengthens its wait while its runs stay quiet and returns to its pace when one is not.

## Why

Quiet automations should not spend runs and allowance.

## Where it lives

src/core/orchestrator/quietPace.ts, scheduler.ts, scheduleStore.ts, src/shared/automation.ts, docs/automation.md

## Checked against upstream

Upstream's scheduler.ts shares 1 of 28 of the fork's added lines and has no quiet pacing; no upstream commit touches src/core/automation.

## For the merge

Keep. Includes a saved-data migration: see docs/saved-data-compatibility.md at the merge.
