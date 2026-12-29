# A repeating automation paces itself while its runs are quiet

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `f191f4773` `533b52ad2`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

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

After the merge of upstream's v0.8.20, upstream's size check (`node scripts/file-sizes.ts --headroom`) refuses a change that grows a code file past 1,800 lines, and src/core/orchestrator/scheduler.ts reached it. The rule's save check and its run reads live in quietPace.ts (`pacedOnSave`, `pacedChangeOf`), and scheduler.ts keeps a call to each. Keep the bulk there when upstream edits scheduler.ts.
