# A moved task drops its old repository's publication origin

- Status: kept (compared with upstream main 7fdd090c2)
- Commits: `2884a1d54` `ba5bca125`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A task that moves to another repository drops the saved publication origin, push address and contribution route of the repository it left.

## Why

The saved origin was laid over whichever repository the task named, so a moved task's merge card read the old fork, and a later push could go back to it.

## Where it lives

src/core/tasks/movedPublication.ts (the fork's own file), with one hook line each in repositoryMove.ts and projectMove.ts, docs/task-graph.md

## Checked against upstream

No upstream file or commit clears a task's delivery origin on a move.

## For the merge

Keep. Re-add the hook lines if upstream reshapes `moveWithinProject`, `restartInRepository` or `moveIntoProject`.
