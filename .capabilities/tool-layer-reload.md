# A developer's changed connector tools load into the running app with no restart

- Status: kept (compared with upstream v0.8.23 6808758448)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream serves a connector whose tools reload, or the fork stops carrying the connector
- Forwarded: no
- Present in the tree: `src/core/connector/fork_toolLayer.ts` `src/core/connector/fork_toolLayerLoader.ts` `src/core/connector/fork_toolLayerShares.ts` `src/core/connector/fork_toolLayerFiles.ts` `src/core/connector/fork_toolLayerEntry.ts` `src/core/connector/fork_picturedAnswer.ts` `scripts/fork_tool-layer.ts` `scripts/fork_tool-layer-build.ts` `tests/fork_tool-layer-build.test.ts` `tests/e2e/fork_tool-layer.spec.ts`

## What

`node scripts/fork_tool-layer.ts` builds the connector's tools from a checkout into one file and hands it to the running app, which serves them from the next call on; `--off` brings back the tools the app was built with.
The app tries a layer before it serves, refuses one it cannot serve and goes on with what it served, and answers each ask in `connector/tool-layer/status.json`.
The consent gate, who is asking and the connector's record stay the running app's, and no session is told or touched.

## Why

The captain asked to develop the tools outside programs call without a production build and a restart of the app for each change, since a change there exposes the app's inner workings and changes none of them.

## Where it lives

src/core/connector/fork_toolLayer.ts, src/core/connector/fork_toolLayerLoader.ts, src/core/connector/fork_toolLayerShares.ts, src/core/connector/fork_toolLayerFiles.ts, src/core/connector/fork_toolLayerEntry.ts, src/core/connector/fork_picturedAnswer.ts, src/core/connector/connector.ts, src/core/connector/homeConnector.ts, scripts/fork_tool-layer.ts, scripts/fork_tool-layer-build.ts, docs/connector.md ("Reloading the tools")

## Checked against upstream

Upstream has no connector, so nothing there reloads one.

## For the merge

Keep. It touches only the fork's own connector files; a tool that imports a new module from outside `src/core/connector/` adds it to `TOOL_LAYER_SHARES`, which `tests/fork_tool-layer-build.test.ts` holds.
