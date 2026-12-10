# Upstream catch-up and its fix-ups

- Status: partly superseded (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `a80307f93` `b48d541c4` `d5fe97407` `a399eaf52` `bcf640bd9` `3d776394a` `5c40db02c`
- Upstream change: `5722a7047`
- Absent from the tree: `servePlacedSessions`
- Present in the tree: `src/core/placed/homePlacedCrew.ts`

## What

a80307f93 is not a small fix-up: it is the fork's squashed catch-up of upstream's changes since the last merge, 2,597 files, and it already carries about 160 of upstream's changes since the sync point (5722a7047, 2481e9c4c, 045341690, cf92de2a1, 4d28adedc, 39ee5548d and 9a9ad14e5 among them). Git still reports 5eb7f2a92 as the merge base, but the fork's content stands well past it, so read "since the sync point" in the other entries with that in mind.
The rest are fix-ups the catch-ups needed: the IPC contract's type is named by its groups so it stays declarable (b48d541c4), imports are sorted (d5fe97407), one release-notes exclusion covers the catch-up (a399eaf52), and three moves of unchanged code keep files under the size warning line: the Claude backend start into src/core/claude/homeClaude.ts and the placed-session answers out of services.ts (bcf640bd9), the connectors section out of the Integrations tab (3d776394a) and the task card button reader out of the task service (5c40db02c).

## Why

Each was needed to bring upstream into the fork and keep its checks green.

## Where it lives

src/shared/ipc.ts, src/core/services.ts, src/core/claude/homeClaude.ts, src/renderer/src/settings/ConnectorsSection.tsx, src/core/tasks/taskCardOp.ts, release-notes/changes/fork-upstream-catch-up.json

## Checked against upstream

Upstream's 5722a7047 split services.ts along its owners. Its replacement for the placed-session answers is src/core/placed/homePlacedCrew.ts (startHomePlacedCrew); the fork already has that file identical to upstream's, and no servePlacedSessions remains in src. (src/core/placed/homePlacedSessions.ts predates the sync point and is a different file.) The Claude backend start has no upstream counterpart.

## For the merge

The placed-session half of bcf640bd9 is already dropped, by a80307f93. Nothing else here is replaced: keep homeClaude.ts, and re-check the size lines of services.ts, IntegrationsTab.tsx and taskService.ts after the next merge.
