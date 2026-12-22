# The first mate reads each head's build and state

- Status: kept (compared with upstream main bbaf6e999)
- Commits: none yet
- Upstream change: none

## What

The first mate's `app_state` read `screens` (`inf:screens:state`) answers the home's own build and one row for each head, a desktop window, a web view page or a phone: its computer, kind, whether it is live and since when, its app version and commit from its hello, whether that is the home's build, its front card, whether it is on view and when it last reported. Naming one head also asks it, with the window ask `inf:window:screen-state` behind the contract change `screen-state`, for its size, theme, what it shows, its link and its last 20 errors, redacted, never a card's words. A window's hello now carries its `build`.

## Why

The captain asked for the first mate to be able to get the application state of any head being run, so it can debug the exact head Infinitary runs.

## Where it lives

src/core/devices/screenStates.ts, src/core/devices/screens.ts, src/core/pi/appReads.ts, src/core/dispatcher.ts, src/core/connection/connection.ts, src/shared/screenState.ts, src/shared/channels/ownWindow.ts, src/shared/channels/cards.ts, src/shared/windowAsks.ts, src/shared/windowRun.ts, src/shared/contract-changes/screen-state.md, src/main/windowState.ts, src/main/shellWindowRuns.ts, src/main/windowRuns.ts, src/main/view/viewBackend.ts, src/main/view/localWindow.ts, src/renderer/src/app/screenState.ts, scripts/renderer-commit.ts, tests/e2e/screens-state.spec.ts, docs/screens.md, docs/view.md

It edits files shared with upstream: electron.vite.config.ts, scripts/limits.ts, src/core/browser/browserViews.ts, src/core/connection/connection.ts, src/core/connection/connection.work.test.ts, src/core/connection/connectionState.ts, src/core/connection/connectionTypes.ts, src/core/coreServices.ts, src/core/dispatcher.ts, src/core/pi/appReads.ts, src/core/placed/workDevices.ts, src/core/services.ts, src/main/app.ts, src/main/besideWindow.ts, src/main/shell.ts, src/main/shellOptions.ts, src/main/view/localWindow.ts, src/main/view/viewBackend.ts, src/renderer/src/app/shellCommands.ts, src/renderer/src/env.d.ts, src/shared/channels/cards.ts, src/shared/channels/ownWindow.ts, src/shared/windowAsks.ts, tests/helpers/connectionClient.ts.

## Checked against upstream

Upstream main bbaf6e999 has no `screens` read and no `screen-state` contract change.

## For the merge

Keep. It rides on the screens entry (connector-screens.md) and the window asks.
