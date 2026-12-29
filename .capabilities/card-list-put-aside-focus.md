# The card list's put-aside line and rows show the keyboard's focus

- Status: kept (compared with upstream main 06d97581f and release v0.8.17 df7f49162)
- Commits: `41999bd5b` `a3365243c` `2b3067a1a`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

Tab to the card list's "N put aside" line or to a put-aside row draws the design system's focus ring, turned inward (`--focus-ring-inset`). The button reset both controls need moved from their inline style into `cardList.css`, and a put-aside row fades its cells rather than itself, so its ring keeps full strength. The folded line, and the last put-aside row once the fold is open, end the list's surface, so their bottom corners take the surface's inner radius, as the waiting rows' listbox does, and the ring follows the rounded foot whole.

## Why

An inline `all: unset` outranks the window's `:where(:focus-visible)` rule, so neither control showed where keyboard focus was (docs/keyboard.md, "Seeing where focus is"). The list's surface clips the line and the put-aside rows' own scroller clips the rows, so an outer ring would be cut at their edges.

## Where it lives

src/renderer/src/app/stage/CardList.tsx (the fold's button and `AsideRow`), src/renderer/src/app/stage/cardList.css, tests/browser/card-list-room.test.tsx (its Tab sections), docs/keyboard.md, the design skill's readme and CardStack.prompt.md

## Checked against upstream

Upstream main's CardList.tsx still resets both controls inline with `all: "unset"` and fades the row with `opacity: 0.72`, and its cardList.css has no rule for them, so upstream draws no ring there either.

## For the merge

Keep, unless upstream rings these two controls itself; then keep upstream's and drop this one. If upstream edits the fold's button or `AsideRow` styles, keep the reset in cardList.css and out of the inline style. If upstream moves the surface's radius or border off `--radius-l` and 1 px, move the folded line's and last put-aside row's foot radius with it.
