# Read a runbook's files in the app

- Status: kept (compared with upstream main c6e78e76da and release v0.8.20 205dcebba)
- Commits: `c3cdf42ee` `0c569d240`
- Upstream change: `a46cd095e`

## What

Settings opens a runbook's files in a viewer instead of opening its folder.

## Why

The captain reads a runbook's files without leaving the app.

## Where it lives

src/renderer/src/settings/RunbookViewer.tsx, src/renderer/src/settings/runbookText.ts, src/renderer/src/settings/RunbooksTab.tsx (the View button), src/core/runbooks/runbooks.ts (`folderToRead`, `files`, `readFile`, `viewFiles`), src/shared/runbooks.ts, docs/runbooks.md

It edits files shared with upstream: src/renderer/src/settings/RunbooksTab.tsx, src/core/runbooks/runbooks.ts (the `folderToRead` line, which also reaches upstream's `view()`) and src/shared/runbooks.ts.

## Checked against upstream

Upstream's only runbookText is the crew session's served text (src/core/orchestrator/crewSession.ts), not a viewer. Upstream a46cd095e adds the runbook file channels (`inf:runbooks:files`, `inf:runbooks:read`) and RunbookFiles, and the viewer reads through them.

## For the merge

Keep. The viewer reads through upstream's channels, and shows View on every runbook row, guarded by the tab's canOpen. The text kinds and the size limit are owned by src/shared/runbooks.ts. The fork's viewFiles keeps its tests but has no app caller; see upstream-catch-up-fixups.md.
