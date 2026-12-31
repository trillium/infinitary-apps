# An older desktop window keeps its cards when first mate cards name projects

- Status: kept (compared with upstream main bfa628bf0 and release v0.8.17 df7f49162)
- Commits: `54845484c` `c4ece3b49`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

The home leaves a first mate card's `projects` out of the card list and card pushes it sends a desktop whose hello does not list `card-projects`, as it already does for the other card fields an older desktop does not read.

## Why

A desktop window from before `card-projects`, such as 0.8.14 controlling a 0.8.17 home, reads cards strictly: one card naming its projects refused its whole card list and every card push, so the window showed no cards and Show the card on a waiting task's record did nothing.

## Where it lives

src/core/connection/cardCompatibility.ts, src/core/connection/viewHello.ts (`cardReadsFor`), src/shared/contract-changes/card-projects.md

## Checked against upstream

Upstream added `projects` in a871a4b46, which v0.8.17 carries; upstream main's cardCompatibility.ts still sends it to every desktop, and its card-projects.md still says a view without the change ignores it.

## For the merge

Keep, unless upstream adds its own downgrade for `projects`; then drop this one and keep upstream's.
