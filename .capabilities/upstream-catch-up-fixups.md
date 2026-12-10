# Fix-ups from the fork's earlier upstream catch-ups

- Status: partly superseded (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `a80307f93` `b48d541c4` `d5fe97407` `a399eaf52` `bcf640bd9` `3d776394a` `5c40db02c`
- Upstream change: `5722a7047`

## What

Merge fix-ups: the IPC contract's type is named by its groups so it stays declarable, imports are sorted, services.ts and taskService.ts move code unchanged to fit the size limit, and one release-notes exclusion covers them.

## Why

Each was needed to bring upstream into the fork and keep its checks green.

## Where it lives

src/shared/ipc.ts, src/core/services.ts, release-notes/changes/fork-upstream-catch-up.json

## Checked against upstream

Not a feature. Upstream's 5722a7047 split services.ts along its owners and now has src/core/placed/homePlacedSessions.ts, so it supersedes the fork's move of the placed-session answers (bcf640bd9) but not its move of the Claude backend start into homeClaude.ts. 3d776394a and 5c40db02c keep the Integrations tab and task service under the size warning line.

## For the merge

Drop the placed-session half of bcf640bd9 and take upstream's homePlacedSessions.ts; keep homeClaude.ts and re-check the size lines of services.ts, IntegrationsTab.tsx and taskService.ts after the merge.
