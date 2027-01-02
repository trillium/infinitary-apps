# A connected program takes a picture of a screen as it is drawn now

- Status: kept (compared with upstream main bbaf6e999)
- Commits: `71c50b181` `26e8506a1` `9a0abe0cf`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/connector/screenshotTool.ts` `src/core/devices/screenPictures.ts` `src/main/view/windowPicture.ts` `src/shared/contract-changes/screen-pictures.md`

## What

The connector's `screenshot` tool, under the `screens` ability and needing `read` too, answers a picture of one screen exactly as the window that draws it draws it at the call, as an MCP image beside the screen's row. The first mate asks the window of the computer the screen is on with the window ask `inf:window:picture`, which only a window whose hello lists `screen-pictures` is sent; that app takes the window's next frame with Chromium's own screenshot command, at most 1,600 pixels on its longer side. With words, the same picture goes to the first mate or, with a task's key, to that task's crewmate. Phones refuse until their apps answer the ask.

## Why

The captain asked for a picture of the card being viewed on the MacBook, as rendered that moment, to use as a reference in a message to the first mate.

## Where it lives

src/core/connector/screenshotTool.ts (`screenshot`, `PicturedAnswer`), src/core/connector/connectorTools.ts (the tool's entry), src/core/connector/talkTool.ts (words with the picture, as `talk_to_first_mate` sends them), src/core/connector/connector.ts (image content), src/core/devices/screenPictures.ts, src/core/devices/screens.ts (`reach`), src/main/view/windowPicture.ts, src/main/view/windowScreens.ts (`picture`), src/main/view/localWindow.ts, src/main/view/viewBackend.ts, src/main/ipc/index.ts, src/shared/channels/ownWindow.ts, src/shared/windowAsks.ts, tests/e2e/connector-screens.spec.ts, docs/screens.md, docs/connector.md, docs/view.md

## Checked against upstream

Upstream main bbaf6e999 has no src/core/connector and no `screen-pictures` contract change, so nothing there takes a picture of a screen for a program; its screenshots are the task browser's pictures of a web page.

## For the merge

Keep. It rides on the connector entry (axi-connector.md), the screens entry (connector-screens.md) and the `screen-pictures` contract change.

Keep connector-screens.spec.ts's `stageAtRest` wait before each picture whose pixels it reads: the tool takes the frame as it is drawn at the call, and a card already counts as visible while it crossfades in, so an earlier picture holds a mixed color, the card before it or neither.
