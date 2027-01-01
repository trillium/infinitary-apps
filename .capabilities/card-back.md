# A command goes back to the last card you used

- Status: kept (compared with upstream v0.8.20 205dcebba, the release the fork carries)
- Commits: `b36974bf5` `b71dd3e91`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/renderer/src/app/cardBack.ts` `src/renderer/src/app/cardBack.test.ts` `src/shared/contract-changes/card-back.md` `talon/infinitary_card_back.talon` `tests/talon-card-back.test.ts` `tests/browser/card-back-list-column.test.tsx` `tests/e2e/card-back.spec.ts`

## What

The window command `cards.back`, "Go back to the last card you used" (⌥⌘B, Ctrl+Alt+B on Linux and Windows, command search, `infinitary-axi window run cards.back`, and "card back" with Talon), shows the last card the person pressed, filled in, replied under or opened in this window, and one card earlier each time it runs again from there. An open card comes up live with the keyboard, one put aside or snoozed comes back to the stack, and a closed one opens read-only and returns to the card it came up over. A choice still being sent is waited for. Settings, Appearance, "Go back to the last card you used" turns the command off; it is on by default.

## Why

The person works by voice and asked for a way back to the card they had just answered, which leaves the stack the moment a choice is made.

## Where it lives

src/renderer/src/app/cardBack.ts (the list, `followUsedCards` and `goBackToCard`), one call each in src/renderer/src/app/store.ts, stageCleared.ts (`noteCardPress`), stage/CardLayer.tsx (`noteRowOpened`) and shellCommands.ts, src/renderer/src/app/commandRefusals.ts, a wait in cardBack.ts on upstream's `presses` for a choice on its way, `cards.back` in src/shared/keyboardCommands.ts, the `card-back` appearance line and settings row, src/shared/contract-changes/card-back.md, talon/infinitary_card_back.talon, docs/keyboard.md ("Going back to a card"), docs/talon-door.md and docs/saved-data-compatibility.md

## Checked against upstream

Upstream v0.8.20 steps through the stack in its own order (`cards.previous`, `cards.next`) and opens a closed card only from a list or a link; nothing there remembers which cards were used.

## For the merge

Keep. No saved-data migration: the setting is its own `card-back` row, written only while off, and a named contract change; the used cards are window memory. If upstream adds a view history, keep `cards.back` answering the last card used, or move its key and words onto upstream's command. If upstream takes ⌥⌘B for a command of its own, give this one another letter and change talon/infinitary_card_back.talon with it: with ⌥ and ⌘ held a Mac reports a bracket or another sign as the character ⌥ types, which the window does not match.
