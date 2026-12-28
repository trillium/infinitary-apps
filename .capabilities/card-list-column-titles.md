# The card list beside a card shows every card's title

- Status: kept (compared with upstream main 706e9a6e1)
- Commits: `ff01e9ee5` `8efddbead`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `tests/browser/card-list-column.test.tsx`

## What

In the 440 px list column beside a card on a wide window, each row, a put-aside one included, is two lines: its dot, kind chip, key and time on the first, and the card's title and its task's title whole under them. It is the row a phone's width already draws. The resting list on the stage keeps its 44 px rows.

## Why

Every row shared one key column as wide as the widest key. One first mate card naming two projects, or one task key written with its project's name, left no room in the column for any row's title, and a longer key pushed the times past the list's edge.

## Where it lives

src/renderer/src/app/stage/CardList.tsx (`twoLines`, `twoLineRowGrid`), docs/renderer.md ("Side-by-side views"), docs/web-view.md ("A phone's width"), the design skill's CardStack.prompt.md, and tests/browser/card-list-column.test.tsx, whose home is the grouped list's (tests/helpers/browserHomes/card-list-groups.ts)

## Checked against upstream

Upstream main 706e9a6e1 draws the column's rows on one line. Its 0e0cb3a00 sizes the key column by the widest key drawn instead of by its length in characters, but the title's track is still `minmax(0, 1fr)` in the same 440 px column, so a wide enough key still takes all of its room.

## For the merge

Keep. In CardList.tsx, where upstream's rows take the surface's columns as a subgrid, let a row with `twoLines` draw `twoLineRowGrid`'s own columns and padding instead, spanning all of the surface's, as a row at a phone's width must too.
