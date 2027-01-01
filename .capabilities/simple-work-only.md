# Keep a model to Simple work only

- Status: kept (compared with upstream main 736d425cd and release v0.8.18 3941e74d6)
- Commits: `195dfaf73` `aa7d3ac77`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/shared/crewSimpleOnlyActions.ts` `src/shared/contract-changes/simple-work-only.md`

## What

A Simple work only switch, in a model's panel on the Models board and on a checked custom model's line, keeps that model at Simple. The fact is saved as the optional `simpleOnly` list of provider/id keys in the `model-slots` settings row (`ModelSlotsState`), with `SIMPLE_ONLY_SLOT` (`"low"`) the one level such a model may hold; the switch sends `inf:models:simple-only:set` (`ModelSlots.setSimpleOnly`), drawn at the press on the Models board (`MODEL_DRAWS.simpleOnly`), and the first mate can set it through the catalog line and panel change `crew-simple-only`. While it is on, Normal, Hard and Premium refuse the model in the panel, on a drag (`dropPlan`) and in the pickers with `settingsLevelsSimpleOnlyRefusal`, which says where to turn it off; turning it on moves a placed model to Simple, and a checked model with the fact is placed at Simple on its first checked Save. The routing ladder (`route()` in routingEngine.ts) skips such a model when a Normal or Premium request falls to Simple and records `skipped <provider/id>: kept to simple work, and this <level> request fell to simple`; a Simple request, a pin or a named model still reaches it. A side from before the change has no such request and draws no such field (contract change `simple-work-only`); an older build reads the model at Simple only, since the same write sets its `assignments` to Simple, and drops `simpleOnly` the next time it writes the row.

## Why

A model placed at Simple was also where Normal and Premium fell back to, so a free or local model could not be kept to the simplest work only.

## Where it lives

src/shared (modelSlots.ts, channels/models.ts, crewSimpleOnlyActions.ts, actions.ts, panelChanges.ts, panelSettings.ts, personal/contracts.ts, windowApi.ts, contract-changes/simple-work-only.md), src/core/routing (modelSlots.ts, routingEngine.ts), src/core/dispatcher.ts, src/preload (api.ts, readableRequest.ts), src/renderer/src/settings (ModelLevels, ModelsSection, SubscriptionsTab, levelDrops, modelPresses.ts, models.css), src/renderer/src/accounts (CustomApiConnections.tsx, where the switch saves through upstream's `save.send` with its refusal beside the row, and a connection on another computer keeps its own error line; customApi.css), every language's settings.json and panel.json, docs/routing.md ("Slots"), docs/custom-api.md, docs/contract.md, docs/saved-data-compatibility.md ("Simple work only"), the docs site's subscriptions-and-quota page, the regenerated contract.json, environment seed and phone files, and the tests tests/e2e/simple-work-only.spec.ts, tests/e2e/simple-only-ladder.spec.ts, tests/e2e/scenarios/simpleOnlySpawn.ts and the unit tests beside modelSlots.ts, routingEngine.ts and levelDrops.ts

## Checked against upstream

Upstream main 736d425cd and v0.8.18 have no `simpleOnly`, `crew-simple-only`, `setSimpleOnly` or Simple work only words; upstream's `modelSlotsStateSchema` holds only `version`, `assignments`, `seen`, `reasoning`, `speed` and `arrived`, and its fallback ladder (`BUCKET_FALLBACK`) has no per-model skip. Upstream's commits since the recorded sync point in the same source files do other work: 65f2c3152 gives routingEngine.ts's `mark()` an optional outcome, clearing it when none is passed, and adds `markExtra`; 7862faf2b adds `ModelSlots.placements()` for the task record's model menu, reading raw `assignments`; 64f3a0a2e removes `crewActions` from the slot view a few lines from `simpleOnly`; 01d98da0e, 885d750e6, 88258fb97, d2afa9a11 and e217a3e23 edit nearby lines of modelSlots.ts, panelChanges.ts, panelSettings.ts, contracts.ts and actions.ts.

## For the merge

Keep. Keep the `simpleOnly` field, `SIMPLE_ONLY_SLOT`, the channel `inf:models:simple-only:set` and the id `crew-simple-only` exactly as homes saved and sent them; the row needs no migration. Through the end-of-file conflict in docs/saved-data-compatibility.md, keep the Simple work only section beside upstream's new sections. After merging, give the skip's `mark(ref, "skipped: kept to simple work")` an outcome (65f2c3152's `mark()` clears it otherwise) and use `markExtra` for the skip among the extras, and make 7862faf2b's `placements()` read `narrowedSlots`, so the model menu shows a kept model at Simple only. Regenerate contract.json, the environment seed and the phone files with their scripts rather than merging them.
