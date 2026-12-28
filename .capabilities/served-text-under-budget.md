# The fork's served text stays under the prompt budgets

- Status: kept (compared with upstream main a66274774 and release v0.8.20 205dcebba)
- Commits: `ecaa9ed9c` `b9826921f`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

The first mate's core and every crewmate reading are at or under the budgets `node scripts/prompt-budget.ts` holds, with the fork's own features still served. `app_change`'s action is a plain name whose values `app_state` lists; how to pick one change's target rides the context row of a project that asks; the code block sentence is in the figures guide for the first mate; and `gather_cards`, `ask_secret`, `ready_for_review` and the cited words sentences say the same in fewer words.

## Why

The fork's features add about 1,200 tokens to the first mate's text and 750 to a crewmate's, and upstream leaves almost no room of its own, so the check on main was red on every push and hid a real overrun.

## Where it lives

src/core/pi/appTools.ts, src/core/pi/cardTool.ts, src/core/pi/taskTools.ts, src/core/pi/secretTools.ts, src/core/pi/crewmateTaskTools.ts, src/core/pi/piResources.ts, src/core/prompts/cardContract.ts, src/core/orchestrator/firstmateContext.ts, resources/runbooks/delivery/crew.md, src/core/prompts/contract-revisions/trim-fork-served-text.md

## Checked against upstream

Upstream trims its own text for the same check: 3de536159 and 700c68ca4 are carried here word for word ahead of the merge that brings them. So is the bare `app_state` index of 7e8676052, with the fork's own additions to it: the description's `onCitedWords` sentence, and in a one-action read the line's own words, `onCitedWords` and `readback`. Upstream's one-action read leaves the line's words out. Upstream still serves `app_change`'s action names as an enum.

## For the merge

Take upstream's version of 3de536159 and 700c68ca4; the text is the same. For 7e8676052 keep the fork's side of src/core/pi/appTools.ts and the `line` key in src/core/core.settings.test.ts, or the additions above are lost. Keep the plain action name in `app_change`. After a merge, run `node scripts/prompt-budget.ts`: upstream's text grows between releases, so a merge can need a trim of its own.
