# A connected program zooms Infinitary's window on a computer it names

- Status: kept (compared with upstream main 7fdd090c2)
- Commits: `8d9d5f073` `9a9eb034a`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/connector/zoomTool.ts` `src/renderer/src/settings/ConnectorZoomRow.tsx` `src/renderer/src/settings/ConnectorSwitchRow.tsx` `src/shared/connectorZoom.ts` `docs/screens.md`

## What

A connected service with the screens ability gets a `zoom` tool: it names a computer, by the name `screens` shows or its own, and reads or sets the Size of Infinitary's window there, as a percent from 80 to 150 or one step larger, smaller or back to 100. The whole window grows or shrinks, the cards' words with it. The first mate's own computer changes its own Size; another computer that controls it is asked through its window, as the first mate's `app_change` asks one. A phone or tablet, a computer that only runs work, an unknown name and an older or unconnected window are refused in words. Settings, Integrations, Connected services has Let programs zoom your windows, on until the person turns it off, kept as `zoomOff` in `connector/connector.json`; while it is off, `window_run` of the size keys' commands is refused too.

## Why

The captain asked to tell an agent that the text needs to be bigger, and have the window and its cards grow on the computer they are at.

## Where it lives

src/core/connector/zoomTool.ts, src/core/connector/connectorTools.ts, src/shared/windowRun.ts (`WINDOW_SIZE_COMMANDS`), src/core/connector/store.ts, src/core/connector/homeConnector.ts, src/core/axi/commandDoor.ts (`bindConnector`), src/shared/preferences.ts (`steppedSize`), src/shared/channels/signIns.ts (`inf:connector:zoom:get` and `:set`), src/shared/contract-changes/connector-zoom.md, src/renderer/src/settings/ConnectorZoomRow.tsx, src/shared/wordsSettingsActions.ts (`connector-zoom`), src/core/connector/connectorZoom.test.ts, src/core/connector/homeConnector.test.ts, tests/e2e/connector-zoom.spec.ts, docs/screens.md ("Zoom"), docs/connector.md, docs/saved-data-compatibility.md ("A connected program's zoom switch")

## Checked against upstream

Upstream has no connector, so no program sets a window's Size there; upstream's Size, size keys and window asks are unchanged by this.

## For the merge

Keep. It rides on the connector entry (axi-connector.md), the screens entry (connector-screens.md) and upstream's `window-size` catalog line and window asks; if upstream renames the line or its sizes, follow it in `zoomTool.ts`.

Its two requests, `inf:connector:zoom:get` and `inf:connector:zoom:set`, are answered in src/core/dispatcher/connectorHandlers.ts with the connector's other Settings requests.
