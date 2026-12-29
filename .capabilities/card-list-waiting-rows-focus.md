# The card list's waiting rows show the keyboard's focus whole

- Status: kept (compared with upstream main 4bd512887 and release v0.8.17 df7f49162)
- Commits: `51105ec1b` `841ce77bb`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

Tab or F6 to the card list's waiting rows (its listbox) draws the design system's focus ring turned inward (`--focus-ring-inset`), so the list's surface no longer cuts it. With nothing put aside, the listbox ends the surface, and its bottom corners take the surface's inner radius, so the ring follows the rounded foot whole.

## Why

The listbox drew the window's outer `--focus-ring`, which the list's surface (`overflow: hidden`) cut at both sides and at its rounded foot, against docs/keyboard.md, "Seeing where focus is".

## Where it lives

src/renderer/src/app/stage/cardList.css (the `[data-card-list-rows]` rules), a pointer comment in src/renderer/src/app/stage/CardList.tsx, tests/browser/card-list-room.test.tsx (its waiting rows' Tab checks and its foot section), docs/keyboard.md, the design skill's readme and CardStack.prompt.md

## Checked against upstream

Upstream main's listbox sets only an inline `outline: none`, and its cardList.css has no focus rule for it, so upstream draws the same cut outer ring.

## For the merge

Keep, unless upstream rings the listbox itself; then keep upstream's and drop this one. If upstream moves the surface's radius or border off `--radius-l` and 1 px, move the listbox's foot radius with it.
