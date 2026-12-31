# Tradeoff charts drawn as bars, or as the plane and radar

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `ca61710ed` `34a61c475` `a973213a9` `02ccf9ffb` `690e47151` `12d389dfb` `527497b2c` `c8ce50a7e` `f9792b491` `ae1964a6e` `de0352545`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/shared/tradeoffBars.ts` `src/shared/tradeoffChartStyle.ts` `src/renderer/src/plugins/frames/tradeoffBarsStyle.ts` `src/shared/contract-changes/tradeoff-chart.md`

## What

A card's tradeoff table draws as bars by default: each option once, in the table's order and its label's own words, beside one bar per heading, each three steps filled up to the option's level after its heading's name, the recommended option's in the accent. The heading names and bars line up in columns down the chart, and a chart 560px wide or less puts each option's bars under its words, which a wide card's chart beside the card mini-map (`.capabilities/card-mini-map.md`) is not. Bars draw any number of headings, two included. Settings, Appearance, "Tradeoff charts" switches between Bars and Radar, which is upstream's drawing (a plane for two headings, a small radar on each option for three or more); the first mate can read and switch it (`tradeoff-chart` in src/shared/appearanceActions.ts). The choice is the window's look (`tradeoffChart`, the `tradeoff-chart` settings row written only while Radar), so the table authors write is unchanged; a phone, a shared page, a client copy, a client's answer page and Infinitary Listen draw bars, each by naming `DEFAULT_TRADEOFF_CHART`, while a caller of `cardBodyMarkup` that names no drawing gets upstream's; the core measures a body at the longer of the two drawings. Pressing an option's words picks it, its focus ring, pills and keyboard cursor work as on the plane, and the table stays folded under the chart.

## Why

The captain found the three-heading radar's triangle no easier to read than a bar chart, and asked to swap how the table is drawn as an appearance option, since a card supplies the table and the app draws it.

## Where it lives

src/shared/tradeoffBars.ts (`barsChart`, `withChosenTradeoffCharts`), src/shared/tradeoffChartStyle.ts, a small hook in src/shared/tradeoffChart.ts (`TradeoffDrawing`, `withTradeoffCharts`' `draw` argument, `pickAttributes` and `optionWords` exported), src/shared/cardBodyMarkup.ts and src/renderer/src/cards/prototypeSrcdoc.ts (the `chart` argument), src/core/cardLinks/cardCopy.ts, src/core/clientCopy/render.ts, src/core/connector/answerPage.ts, src/listen/shared/figures.ts and ios/Infinitary/CardRuntime/cardHost.ts (each names the bars), src/shared/cardSize.ts (the longer drawing), src/renderer/src/plugins/frames/tradeoffBarsStyle.ts (in `frameStylesheet`), src/renderer/src/cards/PrototypeBody.tsx (reads the look), src/shared/preferences.ts, src/shared/settingValues.ts, src/core/storage/settingsStore.ts, src/renderer/src/app/appearance.ts and src/renderer/src/settings/AppearanceTab.tsx (`tradeoffChart`), src/shared/appearanceActions.ts, src/core/connection/cardCompatibility.ts and viewHello.ts (`TRADEOFF_CHART`), docs/card-authoring.md ("The tradeoff chart"), docs/saved-data-compatibility.md ("Tradeoff charts"), docs-site settings.md ("Tradeoff charts", English only), the phone card hosts regenerated, src/shared/tradeoffBars.test.ts, src/core/connector/fork_answerPageBars.test.ts, tests/browser/card-tradeoff-bars.test.tsx, tests/browser/tradeoff-bars-readers.test.ts and tests/share-page/fork_bars.spec.ts

## Checked against upstream

Upstream release v0.8.20 205dcebba draws two headings as a plane and three or more as radar tiles, with no other drawing and no Appearance choice.

## For the merge

Keep. When upstream changes `withTradeoffCharts` or the option markup (`pickAttributes`, `optionWords`), keep the `draw` argument and check that the bars still carry `data-inf-tradeoff-pick` and the words element the frame scripts find. When upstream adds a caller of `cardBodyMarkup` that draws a card for a person, name `DEFAULT_TRADEOFF_CHART` there; leave upstream's tests naming none, so they read upstream's drawing.
