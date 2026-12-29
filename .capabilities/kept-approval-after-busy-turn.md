# A test that a kept merge approval held back by a working crewmate merges after the next merge

- Status: kept (compared with upstream main 7fdd090c2)
- Commits: `a14662e12` `4e5e8d7f5`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/orchestrator/settleOwners.keptMergeBusyTurn.test.ts` `release-notes/changes/kept-approval-after-busy-turn.json`

## What

An integration test plays five steps on the real crew supervisor and settle code. A crewmate is mid-turn. A kept merge approval for one pull request runs and holds back. A merge of another pull request in the same task waits for the turn's end. The turn ends and that merge runs. The test then checks that the kept approval merges once the crewmate's next turn ends, and that the two merges never leave at the same time.

## Why

A model check of the settle lock found a sequence in which the held-back approval never runs again. The model's callers were a simplified copy, so it was unknown whether the app's real callers pick the approval up. They do: the end of every crewmate turn runs the task's kept approvals again (`CrewTurns.afterTurn`). No app code changes; the test keeps that rerun from regressing. It does not guard the retry an approval asks for when it meets another settle holding the task (`KeptMerge.runMergeAuthorization`): in this sequence that retry runs while the crewmate still works and does nothing, and the test passes without it.

## Where it lives

src/core/orchestrator/settleOwners.keptMergeBusyTurn.test.ts, its line in biome.json's unit cohort exclusions, and its row in docs/test-cohorts.md.

## Checked against upstream

Upstream main 7fdd090c2 has no test of this sequence. Its `settleLocks.ts` and `keptMerge.ts` match the fork's, and its `crewTurns.ts` differs only in a check before a turn starts, not in what runs when a turn ends.

## For the merge

Keep. If upstream changes what runs a task's kept approvals when a crewmate's turn ends, run this test and update it to the new caller. A change to the retry after another settle is not checked by this test.
