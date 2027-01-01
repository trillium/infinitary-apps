# A choice moves to the next card at once and comes back when refused

- Status: partly superseded (upstream v0.8.24 draws every card press at once and takes it back on a refusal; the fork keeps the switch and the returned card page note)
- Commits: `40e09f240` `38b809234` `2cb0e008c`
- Upstream change: `6d6fef0b8`
- Lifetime: permanent
- Remove when: upstream ships a switch that keeps a chosen card up, and brings a card page's note back when the page cannot open
- Forwarded: no
- Present in the tree: `src/shared/cardShellClicks.ts` `src/renderer/src/app/predictedCards.ts` `docs/card-threads.md` `src/shared/contract-changes/choice-leaves-at-once.md`

## What

Upstream ships the behavior: every window draws a card's press as it is made and takes it back when it is refused (`primitives/predicted-changes.md`). The fork keeps two things on upstream's shape. Appearance's "Move to the next card as soon as you choose" switch (`choiceLeavesAtOnce` in the look, the `choice-leaves-at-once` settings row written only while off) is on by default, as the fork ships each feature asked for; off, a footer choice and a note's own button are sent but not drawn (`staysUp` in predictedCards.ts), so the card waits for its answer, and the first mate can read and turn it (`choice-leaves-at-once` in src/shared/appearanceActions.ts). A card page's note whose page the browser will not open comes back with the reason (`sayOnReturn` in cardActions.ts).

## Why

The captain asked that a choice move them to the next card and run in the background, and that a choice which fails come back. The window used to keep the card up, reading Working..., until the core answered.

## Where it lives

src/renderer/src/app/predictedCards.ts (`staysUp`), src/renderer/src/app/cardActions.ts (`sayOnReturn`), src/shared/preferences.ts, src/core/storage/settingsStore.ts, src/renderer/src/app/appearance.ts and src/renderer/src/settings/AppearanceTab.tsx (`choiceLeavesAtOnce`), src/shared/appearanceActions.ts, src/shared/contract-changes/choice-leaves-at-once.md, docs/card-threads.md ("A choice leaves at once"), docs/saved-data-compatibility.md ("A choice leaving at once") and cardActions.test.ts

## Checked against upstream

Upstream v0.8.24's 6d6fef0b8 draws every card press at once. It has no switch to keep a chosen card up and no `sayOnReturn`. A choice that opens Settings, Subscriptions or Devices and a button in a card's body leave at once as upstream's do; only a task's browser choice stays up.

## For the merge

Keep the switch, its settings row and `sayOnReturn`; take upstream's prediction for everything else. Where upstream edits `predictedCards.ts`, keep `staysUp` beside the draw of a press.
