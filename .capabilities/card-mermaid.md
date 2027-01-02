# A card's graph written as Mermaid text

- Status: kept (compared with upstream release v0.8.25 5a1e12f1d)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream's cards draw Mermaid text
- Forwarded: no
- Present in the tree: `src/core/pi/fork_cardMermaid.ts` `src/core/prompts/fork_mermaidGuide.ts` `src/core/storage/fork_cardMermaid.ts` `src/shared/fork_cardMermaidActions.ts` `src/renderer/src/settings/fork_CardMermaidRow.tsx` `docs/fork_card-mermaid.md`

## What

A `<pre class="mermaid">` in a card's body, or in a change story's own part, is drawn by the home as inline SVG in the app's theme tokens as the card arrives, with a second, slimmer drawing for a phone when it is wide, so no word is under 11 px. Text Mermaid cannot read, a graph no layout fits to a phone or a kind no card draws refuses the card with the lines and the fix. The crewmate's cards guide and the first mate's figures guide say how to write one. "Mermaid graphs in cards" in Settings, General (`settings.card-mermaid`) is on by default.

## Why

The captain asked whether cards can hold Mermaid graphs, and that it be built if not: "simple and easily expressible. To an agent as well".

## Where it lives

The files above, one call each in src/core/orchestrator/crewToolHooks.ts, src/core/orchestrator/changePublication.ts and src/core/pi/cardTool.ts, the two guides (src/core/prompts/crewGuides.ts and src/core/prompts/firstmateGuides.ts), `sizeRuleOf` in src/shared/cardDiagram.ts, the fork's shared switch files (src/core/fork_settingsHandlers.ts, src/core/orchestrator/fork_crewSettings.ts, src/shared/channels/fork_settings.ts, src/shared/fork_switchActions.ts, src/shared/fork_panelTables.ts, src/shared/fork_settingsPlaces.ts, src/shared/fork_windowApi.ts, src/preload/fork_api.ts, src/preload/fork_requestCopy.ts, src/renderer/src/settings/fork_GeneralRows.tsx), and the `mermaid` development package, bundled into the main build.

## Checked against upstream

git grep for mermaid over v0.8.25's src finds nothing. The only Mermaid code there is `lovely-mermaid`, which Pi brings for a terminal and the app never calls.

## For the merge

Keep. The three calls are one line each: where a card of a crewmate or of the first mate reaches the home, and where a story is prepared. `mermaid` is pinned exactly; its drawing's root `style` and the `var(--mermaid-...)` names are what the theme hangs on, so run src/core/pi/fork_cardMermaid.test.ts and tests/fork_card-mermaid-frames.test.ts when it moves.
