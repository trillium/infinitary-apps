# A connected program reads and moves the cards each screen shows

- Status: kept (compared with upstream main 7fdd090c2, and with upstream main e217a3e23 and release v0.8.18 3941e74d6)
- Commits: `762d55bea` `c51550654` `951fac310` `dadbc110e`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/devices/screens.ts` `src/shared/screens.ts` `docs/screens.md` `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneScreens.swift`

## What

Each desktop window, iPhone and iPad tells the first mate which open card it shows in front. A connected service with the new screens ability reads every screen with its front card and choices (`screens`), and brings an open card to the front of one screen (`show_card`). `screens` takes optional arguments: `machine` keeps the screens on one computer or phone by either of its names, `include` with `card` gives each front card's whole contents, and `include` with `screenshot` gives each screen's picture as `screenshot` takes it, as images after the list, so one call reads what one computer shows and how it looks; with none it answers as before. A service's press on a card is drawn on every screen that shows it before the card leaves. Views and phones that do not list the `screens` contract change get no frame and read services without the ability.

## Why

A program driving the card flow, with a phone or a window as what the captain watches, needs to know what is on screen, put the next card there, and have its presses seen.

## Where it lives

src/core/devices/screens.ts, src/shared/screens.ts, src/core/connector/connectorTools.ts, src/core/connector/screensTool.ts (the screens tool's arguments, words and answer), src/core/connector/homeConnector.ts, src/renderer/src/app/screenReport.ts, src/renderer/src/app/stage/StackedCard.tsx, src/renderer/src/app/predictedCards.ts (clears `programPresses`), ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneScreens.swift (the phone's report and press), ios/Infinitary/InfinitaryApp/PhoneCardFoot.swift (`reviewChoice`), PhoneStyle.swift (`PhoneProgramPress`, drawn inside upstream's `PhoneChoiceFace`) and PhoneReviewSplit.swift (a review button with a model menu; it and its menu are off while a program presses), tests/e2e/connector-screens.spec.ts, ios/Infinitary/InfinitaryUITests/PhoneJourney+Screens.swift, docs/screens.md, docs/connector.md

## Checked against upstream

Upstream has no connector, so nothing there reads or moves screens; upstream's card stack and phone deck draw no program's press.

Upstream main e217a3e23 and v0.8.18 still have no src/core/connector, src/core/devices/screens.ts, src/shared/screens.ts or `screens` contract change, and no `show_card`.

## For the merge

Keep. It rides on the connector entry (axi-connector.md) and the `screens` contract change.
