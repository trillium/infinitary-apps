# "N new" beside the count of cards opens the new cards

- Status: kept (compared with upstream main; upstream draws a plain count there)
- Commits: `23bf52140` `69987b6c1`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

Under the conversation and the resting card list, where the count of cards stands in place of the pager's arrows, "N new" counts every new card on the stack, the stack's shown one included, and is a button: a press, or the next-new key, opens the first new card and then the next, closing the conversation or opening the card in front of the list. Settings, Appearance, "Open new cards from the new count" turns it back into a plain count; it is on by default.

## Why

A person who reads "66 cards" and "4 new" under the conversation expects the "4 new" to take them to those cards, as it does on the stack.

## Where it lives

src/renderer/src/design/cards/CardStack.tsx (`newOpens`), src/renderer/src/app/stack.ts (`newCountFrom`), src/renderer/src/app/stackActions.ts (`showNewCard` given null), src/renderer/src/app/stage/CardLayer.tsx, src/renderer/src/app/commandRefusals.ts, the `new-opens-cards` appearance line and settings row, src/shared/contract-changes/new-opens-cards.md, docs/renderer.md ("The center views")

## Checked against upstream

Upstream's pager draws "N new" beside the count of cards as a plain badge and its key lights the next new row on the resting list.

## For the merge

Keep. No saved-data migration: the setting is its own `new-opens-cards` row, written only while off, and a named contract change. See docs/saved-data-compatibility.md, "New cards from the new count".
