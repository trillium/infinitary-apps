# A connected program reads the first mate's status in one call

- Status: kept (compared with upstream main a5f3b9c006)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `src/core/connector/statusTool.ts` `src/renderer/src/settings/ConnectorSwitchRow.tsx` `src/shared/connectorSwitch.ts` `docs/connector.md`

## What

A connected service with the read ability gets a `first_mate_status` tool: no arguments, one read-only answer with the first mate's state (`working`, `idle` or `no session yet`), model, context size (the newest model request's input and cache counts), compaction count and time, and its last error with whether later turns went on. It reads only `inf:observe:detail` of the first mate. Settings, Integrations, Connected services has Let programs read the first mate's status, on until the person turns it off, kept as `statusOff` in `connector/connector.json`.

## Why

Connected programs were opening the first mate's database and logs through a shell to learn its state and why a reply failed. One read-only call answers that, behind a switch that is on by default.

## Where it lives

src/core/connector/statusTool.ts, src/core/connector/connectorTools.ts, src/core/connector/store.ts, src/core/dispatcher/connectorHandlers.ts, src/shared/connectorSwitch.ts, src/shared/channels/signIns.ts (`inf:connector:status:get` and `:set`), src/shared/contract-changes/connector-status.md, src/renderer/src/settings/ConnectorSwitchRow.tsx, src/shared/wordsSettingsActions.ts (`connector-status`), src/core/connector/connectorStatus.test.ts, docs/connector.md ("The first mate's status"), docs/saved-data-compatibility.md ("A connected program's status switch")

## Checked against upstream

Upstream has no connector, so no program reads the first mate's status there.

## For the merge

Keep. It rides on the connector entry (axi-connector.md) and Observe's gate, which every fork build opens (first-mate-log-page.md); a build with Observe off answers in words that it is unavailable.
