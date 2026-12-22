# A test that a kept merge approval held back by a working crewmate merges after the next merge

- Status: kept (compared with upstream main 7fdd090c2)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `src/core/orchestrator/settleOwners.keptMergeBusyTurn.test.ts` `release-notes/changes/kept-approval-after-busy-turn.json`

## What

An integration test plays five steps on the real crew supervisor and settle code. A crewmate is mid-turn. A kept merge approval for one pull request runs and holds back. A merge of another pull request in the same task waits for the turn's end. The turn ends and that merge runs. The test then checks that the kept approval merges once the crewmate's next turn ends, and that the two merges never leave at the same time.

## Why

A model check of the settle lock found a sequence in which the held-back approval never runs again. The model's callers were a simplified copy, so it was unknown whether the app's real callers pick the approval up. They do: the end of every crewmate turn runs the task's kept approvals again (`CrewTurns.afterTurn`), and an approval that meets another settle holding the task asks to run again when that settle ends (`KeptMerge.runMergeAuthorization`). No app code changes; the test keeps that behavior from regressing.

## Where it lives

src/core/orchestrator/settleOwners.keptMergeBusyTurn.test.ts, its line in biome.json's unit cohort exclusions, and its row in docs/test-cohorts.md.

## Checked against upstream

Upstream main 7fdd090c2 has no test of this sequence. Its `settleLocks.ts` and `keptMerge.ts` match the fork's, and its `crewTurns.ts` differs only in a check before a turn starts, not in what runs when a turn ends.

## For the merge

Keep. If upstream changes when a kept approval runs again, run this test and update it to the new callers.
