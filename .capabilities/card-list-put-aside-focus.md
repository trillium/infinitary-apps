# The card list's put-aside line and rows show the keyboard's focus

- Status: kept (compared with upstream main 06d97581f and release v0.8.17 df7f49162)
- Commits: none yet; the squash commit is named here once it lands
- Upstream change: none

## What

Tab to the card list's "N put aside" line or to a put-aside row draws the design system's focus ring, turned inward (`--focus-ring-inset`). The button reset both controls need moved from their inline style into `cardList.css`, and a put-aside row fades its cells rather than itself, so its ring keeps full strength.

## Why

An inline `all: unset` outranks the window's `:where(:focus-visible)` rule, so neither control showed where keyboard focus was (docs/keyboard.md, "Seeing where focus is"). The list's surface clips the line and the put-aside rows' own scroller clips the rows, so an outer ring would be cut at their edges.

## Where it lives

src/renderer/src/app/stage/CardList.tsx (the fold's button and `AsideRow`), src/renderer/src/app/stage/cardList.css, tests/browser/card-list-aside-focus.test.tsx with its seed in tests/helpers/browserHomes/card-list-aside-focus.ts, docs/keyboard.md, the design skill's readme and CardStack.prompt.md

## Checked against upstream

Upstream main's CardList.tsx still resets both controls inline with `all: "unset"` and fades the row with `opacity: 0.72`, and its cardList.css has no rule for them, so upstream draws no ring there either.

## For the merge

Keep, unless upstream rings these two controls itself; then keep upstream's and drop this one. If upstream edits the fold's button or `AsideRow` styles, keep the reset in cardList.css and out of the inline style.
