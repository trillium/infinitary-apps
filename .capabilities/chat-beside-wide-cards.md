# Chat beside wide cards

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/renderer/src/app/stage/fork_sideThread.ts` `src/renderer/src/app/stage/fork_sideThread.test.ts` `src/renderer/src/app/stage/entryView.ts` `tests/e2e/card-maximize.spec.ts`

## What

A maximized card that takes replies, other than a past card, a task browser's request or a crew column, opens its thread column before any message when the card keeps at least 800 px beside the thread under `maximizedPlacement` (a 1,192 px window at Size 100%, docked panels counted). The column draws as a card's thread beside it always does: the THREAD head, an empty list, the field, then the card's choices with Chat at the right, and the card's own foot row goes away so the body gets its height. Collapse thread (Cmd+\) puts the field back at that card's foot; Restore or a narrower window does the same for a card with no messages; a card with messages behaves as before; Go to the card's reply (Shift+Cmd+L) lands in the side field. Settings > Appearance > Chat beside wide cards (`appearance.chatBesideWideCards`) is on by default, saved only while off as the `chat-beside` row, and the first mate reads and sets it with the `chat-beside` line.

## Why

A maximized card on a wide window left a wide empty margin on both sides of the body while its reply field sat at the foot; the thread column fills one margin with the conversation.

## Where it lives

src/renderer/src/app/stage/fork_sideThread.ts (the predicate), src/renderer/src/app/stage/entryView.ts (one clause in the thread test, `EntryView.sideThread`), src/renderer/src/app/stage/CardLayer.tsx (the facts and the Collapse key), src/renderer/src/app/appearance.ts, src/renderer/src/settings/AppearanceTab.tsx, src/shared (preferences, appearanceActions, settingValues, panel settings lists, settingsPlaces), src/core/storage/settingsStore.ts, src/core/connection (viewHello, cardCompatibility), docs/renderer.md, docs/saved-data/fork_chat-beside.md, the catalog words (English only, `.capabilities/english-only/messages.txt`) and a release note.

## Checked against upstream

Upstream v0.8.23 has no side-pane default for a maximized card; its open issues ask only for wider maximized text. v0.8.23 gives a maximized card's stage the layout's `panelsWidth`, the docked panels without the create-your-own-panel slot, and the predicate reads that same width.

## For the merge

Keep. Zen's maximized card (the Zen switch) goes through the same `entryView`, so it follows the rule with no code of its own. Keep the one clause in `entryView`'s thread test and the `chat-beside` row's place beside `new-opens-cards` in `setAppearance`. The predicate asks `maximizedPlacement` with the width `entryView` hands it for the card itself (`panelsWidth` since v0.8.23); if upstream changes which width a maximized card's stage counts, give `sideThreadFits` the same one, or the column opens where the card does not keep 800 px.
