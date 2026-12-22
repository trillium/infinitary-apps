# Ask on each change as a fork project's Target project

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `124c01bab`
- Upstream change: none

## What

A project that is a fork offers Ask on each change as its Target project, and the first mate asks where each change goes.

## Why

A fork's change may belong in the fork or upstream, and the captain decides each time.

## Where it lives

src/core/orchestrator (starts.ts, hostOps.ts, firstmateContext.ts), src/core/pi/taskTools.ts, docs/forge.md, and the whole-word footer wrap on a card's buttons: src/renderer/src/app/stage/StackedCard.tsx and src/renderer/src/cards/wholeWordGroups.ts (the fork's own file, which holds the wrap's word groups)

It edits files shared with upstream: src/renderer/src/app/stage/StackedCard.tsx.

## Checked against upstream

No upstream file or commit mentions an ask-each-change target.

## For the merge

Keep. The whole-word footer wrap came in with this entry's commit and the merge moved its word groups into wholeWordGroups.ts, leaving footerLift.ts equal to upstream.
