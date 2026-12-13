# Client copy export and Glimmervoid diagram layout

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `f118c3d8f` `503dfc859` `b75a901ec` `86aa6e7ec` `eab60ba7b` `771e334a6`
- Upstream change: none

## What

One project's decisions and progress export as a read-only page by infinitary-client-copy-axi; pictures draw whole on the exported page, and a picture group marked new shows the same whole New tag as a single new picture on cards in the desktop and phone apps and on exported pages. A pure layout module brings in Glimmervoid's wire router and box placement for diagrams. A card's box-and-wire figure is written as data (a script of type application/json marked data-inf-diagram in the figure) that the app draws in theme tokens, and a card whose drawing has a box over a box, a wire through a box or a cut title is refused with each fault named. A diagram whose boxes are all steps or asides is also drawn top to bottom, at most 320 units wide, and a card column narrower than 0.88 times the wide drawing shows that one instead; a fault only in the top-to-bottom drawing keeps the wide drawing alone.

## Why

The captain shows a client a read-only page of a project's decisions, and wants diagrams placed and wired without overlaps.

## Where it lives

src/core/clientCopy, src/shared/clientCopy.ts, src/shared/workClientCopyRequests.ts, src/shared/glimmervoidLayout, src/shared/cardDiagram.ts, src/shared/hostStyle.ts, resources/axi-bin/infinitary-client-copy-axi, docs/client-copy.md

## Checked against upstream

git grep for clientCopy, client copy and glimmervoid over upstream main finds nothing. git grep for data-inf-drawing over release v0.8.18 finds only its unrelated data-inf-drawings-off marker. Upstream main has no release note for the New tag on a picture group (86aa6e7ec is fork-only).

## For the merge

Keep. src/core/prompts/cardContract.ts conflicts with upstream's move of figure-drawing rules into the first mate's figures guide: keep the diagram sentence as its own part read by the crewmate and the figures guide, served only where the drawing computer has diagrams. src/core/orchestrator/taskPlacement.ts carries a `diagrams` flag that scripts/second-copies-ledger.ts counts (17 uses). The client copy work request and its page limit live in src/shared/workClientCopyRequests.ts, spread into `workRequests`, and the placed spec's `clientCopy` field is one line, so src/shared/work.ts stays under the 1,800-line warning line beside upstream's growth.
