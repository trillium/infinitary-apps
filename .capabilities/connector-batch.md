# A connected program reads many cards, or presses Done on many, in one call

- Status: kept (compared with upstream main a5f3b9c006)
- Commits: `24de60744` `161f99133`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/connector/connectorBatch.test.ts` `src/core/connector/batchTools.ts` `src/renderer/src/settings/ConnectorBatchRow.tsx` `src/renderer/src/settings/ConnectorSwitchRow.tsx` `src/shared/connectorBatch.ts` `docs/connector.md`

## What

The connector serves `read_cards`, which reads up to 50 cards in one call as `card` reads each, and `done_many`, which presses Got it or Done on up to 50 notes as `done` does, each answering on its own. Settings, Integrations, Connected services has Let programs read and finish many cards at once, on until the person turns it off, kept as `batchOff` in `connector/connector.json`; off, both tools are left out of the list and refused in words.

## Why

The captain asked for them after the MCP usage review found one conversation reading 681 cards one call at a time, and Duet pressing Done 54 times in 8 minutes.

## Where it lives

src/core/connector/batchTools.ts (`read_cards`, `done_many`), src/core/connector/toolRefusals.ts (`ToolRefused` and `ToolConflict`, moved out of connectorTools.ts), src/core/connector/connectorTools.ts (`readOne`, `doneOne`, `offered`), src/core/connector/connector.ts (`tools/list`), src/core/connector/store.ts (`batchOn`, `setBatchOn`), src/core/dispatcher/connectorHandlers.ts, src/shared/channels/signIns.ts (`inf:connector:batch:get` and `:set`), src/shared/contract-changes/connector-batch.md, src/shared/wordsSettingsActions.ts (`connector-batch`), src/renderer/src/settings/ConnectorBatchRow.tsx, src/renderer/src/settings/ConnectorSwitchRow.tsx (the row both this and the zoom switch draw), docs/connector.md, docs/saved-data-compatibility.md

## Checked against upstream

Upstream has no connector, so it has no card tools to batch.

## For the merge

Keep. It rides on the connector entry (axi-connector.md). `card` and `done` keep their own `run` through `readOne` and `doneOne`; carry any upstream change to either there. `ConnectorZoomRow.tsx` is now a wrapper over `ConnectorSwitchRow.tsx`, so carry any upstream change to the zoom row there.
