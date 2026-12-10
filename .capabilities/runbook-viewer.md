# Read a runbook's files in the app

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `c3cdf42ee` `0c569d240`
- Upstream change: none

## What

Settings opens a runbook's files in a viewer instead of opening its folder.

## Why

The captain reads a runbook's files without leaving the app.

## Where it lives

src/renderer/src/settings/RunbookViewer.tsx, src/renderer/src/settings/runbookText.ts, docs/runbooks.md

## Checked against upstream

Upstream's only runbookText is the crew session's served text (src/core/orchestrator/crewSession.ts), not a viewer; no upstream commit adds one.

## For the merge

Keep.
