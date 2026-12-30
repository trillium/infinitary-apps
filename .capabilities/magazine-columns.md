# A maximized card's prose body in two balanced columns

- Status: kept (no upstream column layout; upstream issues 1205, 1893 and 1708 ask for wider maximized text and are still in triage)
- Commits: `3527fc3cb` `56b48d888`
- Upstream change: none

## What

Settings → Appearance → Two columns on wide cards (`appearance.magazineColumns`, on by default, the `magazine-columns` row written only while off, the first mate's `magazine-columns` line) lays the body of a maximized card that reads as prose in two balanced CSS columns: 40 to 66 characters each, a 48 px gap, a hairline between them, centered once both reach 66.
Boxes, figures, questions, list items and parts with change bars stay whole; tables, code, pictures and figures in the reading flow span both columns; a band taller than one screen is cut into screen-high pieces by an empty `data-inf-band-break` marker, each piece measured as drawn once its marker is in, since balanced columns are not two exact halves. A preview, a card on the stage and the switch off keep today's layout.

## Why

The captain's maximized card in a 1,382 px window used 580 px and left about 720 px empty, left and right of one narrow column.

## Where it lives

src/renderer/src/cards/fork_magazineColumns.ts (the style), src/renderer/src/cards/fork_magazineColumnsHost.ts (the switch and the reading height), src/shared/plugins/fork_frameMagazineScript.ts (the bridge chunk), src/shared/fork_magazineActions.ts, src/renderer/src/cards/fork_magazineReadingAnchor.ts (the reading place across a column change), tests/browser/fork_magazine-columns.test.tsx, tests/browser/fork_magazine-columns-bars.test.tsx, tests/browser/fork_magazine-columns-place.test.tsx, docs/renderer.md ("Two columns on maximized cards")

Upstream files carry hooks only: `PrototypeBody.tsx` (the style beside `fontFrameStyle`, the `magazine` prop), `frameController.ts` and `FrameMount.tsx` (`columns` and `page` with the width message), `bridge.ts` (the message's type and the frame's `magazine-place`), `CardLayer.tsx` and `cardMaximize.ts` (the reading anchor stands aside while a card is in two columns), `frameScript.ts` (the chunk's splice and `magazineWidth(data)` in the width handler) and the settings wiring each Appearance switch needs.

## Checked against upstream

No upstream file lays a card body out in columns; upstream's `CARD_MAXIMIZED_STYLE` centers one 66-character column.

## For the merge

Keep. Three upstream tests set the switch off because they measure one column: `tests/browser/card-table-scroll.test.tsx`, `tests/browser/card-maximize-wide.test.tsx` and `tests/e2e/card-maximize.spec.ts`; a merge that takes upstream's version of one must put that line back. `frameScript.ts` changes the bridge's text, so repin `FRAME_BRIDGE_SHA256` (`src/main/security/frameBridgeHash.test.ts`) and regenerate the phone card hosts after every merge that touches the bridge. The style leans on `CARD_MAXIMIZED_STYLE`'s `READING` rules and `CHANGE_GUTTER_PX`; if upstream renames them, the browser test at 1,382 and 1,100 px fails. That test opens the window once, in its first case, and every case shares it: opening it takes most of the file's time on a hosted Linux runner.
