# infinitary-axi served as an MCP connector

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162; the abilities and consents ticks with upstream main e217a3e23 and release v0.8.18 3941e74d6)
- Commits: `cef552639` `c00170783`
- Upstream change: none

## What

The app serves infinitary-axi as an MCP connector on this computer, with grants, a card gate and a Settings section for connectors.

In that section, a connected service's abilities and consents are ticks the captain changes at any time without removing the service. A tick sends one change through `inf:connector:allowed`, applied to the lists as they stand, so quick presses do not overwrite each other, and it raises no new connect card. A cleared ability or consent applies on the service's next call; a newly ticked ability's tools appear once the program lists its tools again. A window whose home does not list the `connector-allowed` change shows the lists as words, as before.

## Why

Other agent tools on the computer can use the crew's commands through MCP.

Before the ticks, Pause and Remove were a connected service's only changes, so allowing an ability missed on the connect card meant removing the program and connecting it again.

## Where it lives

src/core/connector, src/shared/connector.ts, src/renderer/src/settings/ConnectorsSection.tsx, docs/connector.md

The ticks add `ConnectorStore.tick` and `connectorTickSchema`, src/renderer/src/settings/integrations.css, src/shared/contract-changes/connector-allowed.md, tests/e2e/connector-ticks.spec.ts, the docs site's Integrations page in every language, and the `inf:connector:allowed` channel (`setConnectorAllowed` in the window's API) beside the fork's pause and remove lines in upstream's src/shared/channels/signIns.ts, src/shared/windowApi.ts, src/preload/api.ts, src/shared/actionCoverage.ts and src/core/dispatcher.ts.

## Checked against upstream

No upstream file serves infinitary-axi as a connector. Upstream's MCP work since the sync point (b79ba621e, f2b8220bc) is about the crew signing in to web MCP servers and limiting loopback MCP addresses, the other direction.

Upstream main e217a3e23 and v0.8.18 still have no src/core/connector, no `inf:connector` channel and no Connected services section on the docs site's Integrations page, so the ticks extend the fork's own connector.

## For the merge

Keep. Through a conflict in upstream's signIns.ts, windowApi.ts, preload/api.ts, actionCoverage.ts or dispatcher.ts, keep `inf:connector:allowed` and `setConnectorAllowed` beside the fork's `inf:connector:pause` and `inf:connector:remove` and their `pauseConnector` and `removeConnector`, and regenerate docs/contract.json with `scripts/generate-contract.ts` rather than merging it.
