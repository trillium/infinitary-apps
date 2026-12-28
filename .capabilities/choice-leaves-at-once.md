# A choice moves to the next card at once and comes back when refused

- Status: kept (compared with upstream main 736d425cd)
- Commits: `40e09f240` `38b809234` `05725affa`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/shared/cardShellClicks.ts` `src/renderer/src/app/stackActions.ts` `docs/card-threads.md` `src/shared/contract-changes/choice-leaves-at-once.md`

## What

A footer choice on a card leaves the stack as it is sent, and the next card comes up while the core takes the choice. The window keeps the choice as a `choose` intent of the shared intent table (`foldCards`, `cardEvidence` in src/shared/intents.ts) until the owner's list drops the card. A refused or failed choice draws the owner's last list again and brings its card to the front with the refusal, keeping its picks, words and attachments; it takes the keys only when nothing was pressed since and the captain is not typing in the card now shown or reading the conversation. A note's own button leaves the same way as a `close` intent. A note's failed press shows only its reason, as a failed choice does: the preload sends `inf:cards:note-done` through `readableRequest`, which takes off Electron's remote-method prefix. A choice with an `open` effect, a host op that opens Subscriptions or Devices (`waitsForAnswer` in src/shared/cardShellClicks.ts) and a button in the card's body wait on the card as before. The card overlay keeps its panel until the last card's choice is accepted (`stackEmptied` in src/renderer/src/app/stack.ts). Appearance's "Move to the next card as soon as you choose" switch (`choiceLeavesAtOnce` in the look, the `choice-leaves-at-once` settings row written only while off) is on by default, as the fork ships each feature asked for; off, every choice waits on its card as upstream's does, and the first mate can read and turn it (`choice-leaves-at-once` in src/shared/appearanceActions.ts).

## Why

The captain asked that a choice move them to the next card and run in the background, and that a choice which fails come back. The window used to keep the card up, reading Working..., until the core answered.

## Where it lives

src/shared/cardShellClicks.ts (`waitsForAnswer`), src/renderer/src/app (stackActions `leaveForChoice`, `settleChoice`, `choiceIntents` and the fold in `applyCards`; stack `stackEmptied`; cardActions `actOnCard`, `pressNote` and `kickBack`; cardDrafts `heldCardIds`, which keeps a card's draft while its choice is on its way), src/renderer/src/overlay/CardOverlay.tsx, src/shared/preferences.ts, src/core/storage/settingsStore.ts, src/renderer/src/app/appearance.ts and src/renderer/src/settings/AppearanceTab.tsx (`choiceLeavesAtOnce`), src/shared/appearanceActions.ts, src/shared/contract-changes/choice-leaves-at-once.md, src/preload/api.ts and src/preload/readableRequest.ts (`noteDone`), docs/card-threads.md ("A choice leaves at once"), docs/saved-data-compatibility.md ("A choice leaving at once"), docs/card-overlay.md, cardActions.test.ts, cardDrafts.test.ts, stackEmptied.test.ts and tests/e2e/card-action-feedback.spec.ts

## Checked against upstream

Upstream main 736d425cd keeps a chosen card up until the core answers and drops it only on the owner's next list; it has no `choiceIntents`, `leaveForChoice` or `waitsForAnswer`. The phone already predicts choices there and here (docs/ios.md, "Changes show at the tap").

## For the merge

Keep. Upstream's bd5d1cd01 adds a Critique choice on plan cards (`action.critique === true`) that keeps the card up while its critique runs, and skips the acceptance step in `actOnCard` with `!critiques`: when it comes in, a critique choice must wait on its card too, so make `waitsForAnswer` (or `leavesAtOnce` in `actOnCard`) return true for it, and add a case to the "a choice leaves at once" tests in cardActions.test.ts.
