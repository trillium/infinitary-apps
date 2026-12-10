# Ask on each change as a fork project's Target project

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `124c01bab`
- Upstream change: none

## What

A project that is a fork offers Ask on each change as its Target project, and the first mate asks where each change goes.

## Why

A fork's change may belong in the fork or upstream, and the captain decides each time.

## Where it lives

src/core/orchestrator (starts.ts, hostOps.ts, firstmateContext.ts), src/core/pi/taskTools.ts, docs/forge.md

## Checked against upstream

No upstream file or commit mentions an ask-each-change target.

## For the merge

Keep.
