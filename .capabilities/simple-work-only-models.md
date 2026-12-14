# Keep a model to Simple work only

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `195dfaf73`
- Upstream change: none
- Present in the tree: `src/shared/crewSimpleOnlyActions.ts` `tests/e2e/simple-work-only.spec.ts` `tests/e2e/simple-only-ladder.spec.ts`

## What

A Simple work only switch, in a model's panel on the Models board and on a checked custom model's line (`inf:models:simple-only:set`), keeps that model at Simple. While it is on, Normal, Hard and Premium refuse the model with a line naming the panel where it turns off, on a drag and in the pickers. The routing ladder skips such a model when a Normal or Premium request falls to Simple and records each skip in the routing reasons; a Simple request, a pin and a named model still reach it. A checked model that already carries the fact is placed at Simple on its first checked Save.

## Why

A small or slow model can be worth using for simple work without ever taking a harder request that fell down the ladder.

## Where it lives

src/shared/modelSlots.ts and src/core/routing/modelSlots.ts (`simpleOnly` in the `model-slots` settings row, `SlottedRef.simpleOnly`), src/core/routing/routingEngine.ts (the skip), src/core/dispatcher.ts, src/shared/channels/models.ts, src/shared/crewSimpleOnlyActions.ts (spread into src/shared/actions.ts), src/renderer/src/settings (ModelLevels, levelDrops, ModelsSection, SubscriptionsTab), src/renderer/src/accounts/CustomApiConnections.tsx, src/shared/contract-changes/simple-work-only.md, docs/routing.md ("Slots"), docs/custom-api.md, docs/saved-data-compatibility.md ("Simple work only"), the docs site's subscriptions-and-quota page, and tests/e2e/simple-work-only.spec.ts and simple-only-ladder.spec.ts

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no Simple work only fact: no `simpleOnly` in src, and their `route()` lets every placed model take a request that fell to Simple.

## For the merge

Keep. It adds no migration and keeps the saved format at revision 1, so a build from before it still opens the data. Bringing it onto upstream v0.8.18 met no conflict, but its import and spread brought src/shared/actions.ts to 1,801 lines; upstream-catch-up-fixups.md says how that file stays at the warning line. Through a conflict in routingEngine.ts, keep the skip beside upstream's `BUCKET_FALLBACK`.
