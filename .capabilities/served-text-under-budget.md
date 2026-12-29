# The fork's served text stays under the prompt budgets

- Status: kept (compared with upstream main a66274774 and release v0.8.20 205dcebba)
- Commits: `ecaa9ed9c` `4638b1e08` `7c59449c7` `4efc8601a`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

The first mate's core and every crewmate reading are at or under the budgets `node scripts/prompt-budget.ts` holds, with the fork's own features still served. `app_change`'s action is a plain name whose values `app_state` lists; how to pick one change's target rides the context row of a project that asks; the code block sentence is in the figures guide for the first mate; and `gather_cards`, `ask_secret`, `ready_for_review`, `project_gates` and the cited words sentences say the same in fewer words. As a typed tool, `prepare_change`'s story leaves `risk` and `requiredActions` open and points to `emit_card`'s shapes, which a session on tools already holds; commands keep the whole shape. `screen_step`'s description drops its opening "Optional:" and its sentence on the cards the app marks itself, and `emit_card`'s `reason` and `spawn_crewmate`'s `shape.decision_cards` no longer list the values their enums hold; the first mate's core and both seats' tools take upstream's later trims named below.

## Why

The fork's features add about 1,200 tokens to the first mate's text and 750 to a crewmate's, and upstream leaves almost no room of its own, so the check on main was red on every push and hid a real overrun. The project map's `project_gates` tool then added 267 tokens to a crewmate reading 8 tokens under its budget, and the check went red again. Cards naming their screen step then added 210 tokens to a first mate core 184 under its budget, and Just handle it 105 more to it and about 250 to the largest crewmate reading.

## Where it lives

src/core/pi/appTools.ts, src/core/pi/cardTool.ts, src/core/pi/taskTools.ts, src/core/pi/secretTools.ts, src/core/pi/crewmateTaskTools.ts, src/core/pi/piResources.ts, src/core/prompts/cardContract.ts, src/core/orchestrator/firstmateContext.ts, resources/runbooks/delivery/crew.md, src/core/pi/forgeTools.ts, src/core/projectStages/projectGatesTool.ts, src/core/prompts/contract-revisions/trim-fork-served-text.md, src/core/prompts/contract-revisions/trim-project-gates-and-story-shapes.md, src/core/pi/crewTools.ts, src/core/pi/supervisionTools.ts, src/core/pi/pluginTools.ts, src/core/prompts/contract-revisions/trim-after-screen-step-and-just-handle-it.md

## Checked against upstream

Upstream trims its own text for the same check: 3de536159 and 700c68ca4 are carried here word for word ahead of the merge that brings them. So is the bare `app_state` index of 7e8676052, with the fork's own additions to it: the description's `onCitedWords` sentence, and in a one-action read the line's own words, `onCitedWords` and `readback`. Upstream's one-action read leaves the line's words out. Upstream still serves `app_change`'s action names as an enum. The story shapes on tools are 8e5c38d527's `storyParameter`, its story sentence and its two tests in src/core/pi/crewmateTaskTools.test.ts, carried word for word; that commit's other parts, the stops line's move and the `read_workflow` and `download_artifact` wording, are not. The core's two sentences of f5bf6cdf3a7 are carried word for word, and so is 984ef72c756's drop of the shape group's second sentence; that commit's bare `origin` and `ask_id` pointers are not, since upstream's bare `origin` keeps a field label the fork's lacks. Nine of 8cff206d7c0's drops of what the app does or answers are carried word for word: `emit_card`'s `files` and `reads`, `spawn_crewmate`'s `from_card` and `repairs_batch`, `update_task`'s `correct_required_action`, `supervision_log`, `flag_duplicate` and both of `install_plugin`'s; its other parts are not.

## For the merge

Take upstream's version of 3de536159 and 700c68ca4; the text is the same. For 7e8676052 keep the fork's side of src/core/pi/appTools.ts and the `line` key in src/core/core.settings.test.ts, or the additions above are lost. Keep the plain action name in `app_change`. Take upstream's version of 8e5c38d527 in src/core/pi/forgeTools.ts and src/core/pi/crewmateTaskTools.test.ts, whose story parts are the same text, and its docs/axi-commands/open-story-parts.md, which says what docs/forge.md's "Saved change stories" says here. Take upstream's version of f5bf6cdf3a7 in src/core/pi/piResources.ts, of 984ef72c756 in src/core/pi/crewTools.ts, and of 8cff206d7c0's lines named above; the text is the same. After a merge, run `node scripts/prompt-budget.ts`: upstream's text grows between releases, so a merge can need a trim of its own.
