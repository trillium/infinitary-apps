# Promised steps stay open

- Status: kept (compared with upstream main a5f3b9c006 and release v0.8.20)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

A first mate's note or thread reply to a captain message lists each step it still owes in a typed `owes` field, and the app files each as a task assigned to the first mate that stays open until it is closed with evidence or dropped with a reason. Settings, Intelligence, Keep promised steps open turns it off, from any computer's window.

## Why

A promise made only in a note's words was lost when a conversation condensed. The captain asked for promised next steps to be kept as open items (FORK-1158, part promised-steps).

## Where it lives

src/core/orchestrator/owedSteps.ts, src/core/orchestrator/firstmateTools.ts, src/core/pi/cardTool.ts, src/shared/owedStep.ts, src/shared/promisedStepsActions.ts, src/core/settingsChannels.ts, src/renderer/src/settings/PromisedStepsRow.tsx, docs/task-capture.md

## Checked against upstream

Upstream's `firstmateSteps.ts` files a merge's first-mate steps and nothing files a step from a note; upstream's emit_card has no `owes`. The fork reuses upstream's filing path from its own file.

## For the merge

Keep. The hooks in upstream files are small: `owes` on `emit_card`'s parameters and card type, one call and one lint line in firstmateTools.ts, one context key, one settings channel pair and one row in SubscriptionsTab.tsx. Saved data keeps its format (docs/saved-data-compatibility.md, "Promised steps").
