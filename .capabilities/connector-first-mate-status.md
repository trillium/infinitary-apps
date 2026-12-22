# A connected program reads the first mate's status in one call

- Status: kept (compared with upstream main a5f3b9c006)
- Commits: this change, named in the entry once it lands
- Upstream change: none
- Present in the tree: `src/core/connector/statusTool.ts` `src/renderer/src/settings/ConnectorStatusRow.tsx` `src/shared/connectorStatus.ts` `docs/connector.md`

## What

A connected service with the read ability gets a `first_mate_status` tool: no arguments, one read-only answer with the first mate's state (`working`, `idle` or `no session yet`), model, context size (the newest model request's input and cache counts), compaction count and time, and its last error with whether later turns went on. It reads only `inf:observe:detail` of the first mate. Settings, Integrations, Connected services has Let programs read the first mate's status, on until the person turns it off, kept as `statusOff` in `connector/connector.json`.

## Why

The MCP usage review found Claude Duet opening the first mate's database and logs through a shell 52 times in a week, and a claude.ai agent grepping logs for 19 s to learn why a reply failed (brain-cvle2). The captain asked for it to be built.

## Where it lives

src/core/connector/statusTool.ts, src/core/connector/connectorTools.ts, src/core/connector/store.ts, src/core/dispatcher/connectorHandlers.ts, src/shared/connectorStatus.ts, src/shared/channels/signIns.ts (`inf:connector:status:get` and `:set`), src/shared/contract-changes/connector-status.md, src/renderer/src/settings/ConnectorStatusRow.tsx, src/shared/wordsSettingsActions.ts (`connector-status`), src/core/connector/connectorStatus.test.ts, docs/connector.md ("The first mate's status"), docs/saved-data-compatibility.md ("A connected program's status switch")

## Checked against upstream

Upstream has no connector, so no program reads the first mate's status there.

## For the merge

Keep. It rides on the connector entry (axi-connector.md) and Observe's gate, which every fork build opens (first-mate-log-page.md); a build with Observe off answers in words that it is unavailable.
