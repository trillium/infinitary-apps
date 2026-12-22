# A connected program reads and moves the cards each screen shows

- Status: kept (compared with upstream main 7fdd090c2, and with upstream main e217a3e23 and release v0.8.18 3941e74d6)
- Commits: `762d55bea` `c51550654` `951fac310`
- Upstream change: none
- Present in the tree: `src/core/devices/screens.ts` `src/shared/screens.ts` `docs/screens.md` `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneScreens.swift`

## What

Each desktop window, iPhone and iPad tells the first mate which open card it shows in front. A connected service with the new screens ability reads every screen with its front card and choices (`screens`), and brings an open card to the front of one screen (`show_card`). `screens` takes optional arguments: `machine` keeps the screens on one computer or phone by either of its names, `include` with `card` gives each front card's whole contents, and `include` with `screenshot` gives each screen's picture as `screenshot` takes it, as images after the list, so one call reads what one computer shows and how it looks; with none it answers as before. A service's press on a card is drawn on every screen that shows it before the card leaves. Views and phones that do not list the `screens` contract change get no frame and read services without the ability.

Each screen also says how it views that card: maximized or not, how far down it is, and the picture, diagram, recording, log, part or file open over it. `show_card` sets the size, the place and the picture by its number in the body, for that visit only. A switch at the top of Connected services, Let programs see and guide your screens, is on by default and, off, refuses `screens`, `show_card` and `screenshot` to every service; a service ticked for commands still runs those through `window_run`. The first mate turns it on the captain's typed words (`connector-screens`), never on words that came through a connected program. The `screen-view` contract change carries both to paired devices.

## Why

A program driving the card flow, with a phone or a window as what the captain watches, needs to know what is on screen, put the next card there, and have its presses seen. A phone beside the person is a side viewer such a program guides, so it needs to see and set where in the card the person is.

## Where it lives

src/core/devices/screens.ts, src/shared/screens.ts, src/core/connector/connectorTools.ts, src/core/connector/screensTool.ts (the screens tool's arguments, words and answer, and show_card's words and wait), src/core/connector/homeConnector.ts, src/renderer/src/app/screenReport.ts, src/renderer/src/app/shownCardView.ts, src/renderer/src/app/stage/useShownCardView.ts, src/renderer/src/app/stage/CardLayer.tsx (small hooks: a program's size ask and held place, the viewer's shown picture and the open part's state), src/renderer/src/plugins/frames/frameController.ts (the picture ask beside the reveal), src/renderer/src/cards/numberedPictures.ts, src/renderer/src/settings/ConnectorScreensRow.tsx (the switch), src/shared/wordsSettingsActions.ts (its typed-words line), src/shared/plugins/framePictureScript.ts and frameScript.ts (a picture's number; both are in the frame script's pinned hash), src/renderer/src/app/stage/StackedCard.tsx, ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneScreens.swift (the phone's report and press), ios/Infinitary/InfinitaryApp/PhoneCardFoot.swift, ios/Infinitary/InfinitaryApp/PhoneCardViewing.swift and CardWebView.swift (how the phone views its card), ios/Infinitary/CardRuntime/cardHost.ts, tests/e2e/connector-screens.spec.ts, ios/Infinitary/InfinitaryUITests/PhoneJourney+Screens.swift, docs/screens.md, docs/connector.md

## Checked against upstream

Upstream has no connector, so nothing there reads or moves screens; upstream's card stack and phone deck draw no program's press.

Upstream main e217a3e23 and v0.8.18 still have no src/core/connector, src/core/devices/screens.ts, src/shared/screens.ts or `screens` contract change, and no `show_card`.

## For the merge

Keep. It rides on the connector entry (axi-connector.md) and the `screens` contract change. CardLayer.tsx and frameController.ts keep upstream's own layout with the fork's hooks added in place; the bulk of the fork's code is in its own files, so a merge re-adds the hooks to upstream's version of those two files.
