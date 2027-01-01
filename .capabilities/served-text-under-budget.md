# The fork's served text stays under the prompt budgets

- Status: kept (compared with upstream release v0.8.24 4bba6f4b7)
- Commits: `ecaa9ed9c` `4638b1e08` `7c59449c7` `4efc8601a` `35a731f7b` `e059a9a25`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

The first mate's core and every crewmate reading are at or under the budgets `node scripts/prompt-budget.ts` holds, with the fork's own features still served. `app_change`'s action is a plain name whose values `app_state` lists, as upstream's now is; how to pick one change's target rides the context row of a project that asks; the code block sentence is in the figures guide for the first mate; and `gather_cards` and `task priority` (drop what the app then does), `ask_secret`, `ready_for_review`, `project_gates` and the cited words sentences say the same in fewer words. As a typed tool, `prepare_change`'s story leaves `risk` and `requiredActions` open and points to `emit_card`'s shapes, which a session on tools already holds; commands keep the whole shape. `screen_step`'s description drops its opening "Optional:" and its sentence on the cards the app marks itself, and `emit_card`'s `reason` and `spawn_crewmate`'s `shape.decision_cards` no longer list the values their enums hold; the first mate's core and both seats' tools take upstream's later trims.

## Why

The fork's features add about 1,200 tokens to the first mate's text and 750 to a crewmate's, and upstream leaves almost no room of its own, so the check on main was red on every push and hid a real overrun. The project map's `project_gates` tool then added 267 tokens to a crewmate reading 8 tokens under its budget, and the check went red again. Cards naming their screen step then added 210 tokens to a first mate core 184 under its budget, and Just handle it 105 more to it and about 250 to the largest crewmate reading. On upstream v0.8.23, whose own first mate text reads 29,180 tokens of its 29,304, the fork's features put the first mate at 29,457.

## Where it lives

src/core/pi/appTools.ts, src/core/pi/cardTool.ts, src/core/pi/taskTools.ts, src/core/pi/secretTools.ts, src/core/pi/crewmateTaskTools.ts, src/core/pi/piResources.ts, src/core/prompts/cardContract.ts, src/core/orchestrator/firstmateContext.ts, resources/runbooks/delivery/crew.md, src/core/pi/forgeTools.ts, src/core/projectStages/projectGatesTool.ts, src/core/prompts/contract-revisions/trim-fork-served-text.md, src/core/prompts/contract-revisions/trim-project-gates-and-story-shapes.md, src/core/pi/crewTools.ts, src/core/pi/supervisionTools.ts, src/core/pi/pluginTools.ts, src/core/prompts/contract-revisions/trim-after-screen-step-and-just-handle-it.md, src/core/prompts/firstmateGuides.ts, docs/orchestrator-contract.md, src/core/prompts/contract-revisions/carry-upstream-task-settings-guide-moves.md

## Checked against upstream

Upstream release v0.8.24 4bba6f4b7 holds every upstream trim this entry once carried ahead of its merge, 8987a379e's guide moves included, and serves `app_change`'s action as a plain string too, refusing a wrong name through `validationFields`. The fork keeps only its own words: the fork's description line on `app_change`'s action, the cited words sentence on `app_state` with `onCitedWords` and a one-action read's own words and `readback`, and the fewer words for `gather_cards`, `ask_secret`, `ready_for_review`, `project_gates`, the cited words sentences, `screen_step`, `emit_card`'s `reason` and `spawn_crewmate`'s `shape.decision_cards`.

## For the merge

Keep the fork's side of src/core/pi/appTools.ts. After a merge, run `node scripts/prompt-budget.ts`: upstream's text grows between releases, so a merge can need a trim of its own.
