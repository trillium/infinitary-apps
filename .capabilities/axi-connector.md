# infinitary-axi served as an MCP connector

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `cef552639`
- Upstream change: none

## What

The app serves infinitary-axi as an MCP connector on this computer, with grants, a card gate and a Settings section for connectors.

## Why

Other agent tools on the computer can use the crew's commands through MCP.

## Where it lives

src/core/connector, src/shared/connector.ts, src/renderer/src/settings/ConnectorsSection.tsx, docs/connector.md

## Checked against upstream

No upstream file serves infinitary-axi as a connector. Upstream's MCP work since the sync point (b79ba621e, f2b8220bc) is about the crew signing in to web MCP servers and limiting loopback MCP addresses, the other direction.

## For the merge

Keep.
