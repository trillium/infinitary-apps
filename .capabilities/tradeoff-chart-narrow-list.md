# A narrow tradeoff chart lists its options at the body's size

- Status: kept (compared with upstream main e217a3e23 and release v0.8.18 3941e74d6)
- Commits: `81c5fa8c9` `5c09d531d`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `tests/browser/card-tradeoff-narrow.test.tsx` `tests/helpers/browserHomes/card-tradeoff-narrow.ts`

## What

A two-heading tradeoff chart 480px wide or less, as on a phone, drops its axes and its 3 by 3 field and lists its options one under another, in the order the plane reads them. Each listed option spans the chart at the body's text size, with its As built and Recommended pills and its ring hung in the indent as an option row's control is. Under its words, each heading's name sits beside three pips filled up to the option's level (`data-inf-tradeoff-levels`), the recommended option's in the accent. A press anywhere on a listed option picks it. Upstream's advice tags are kept whole on their line like the other pills, and the level words and bar names follow upstream's reading font with no capitals. A wider chart, as on the Mac, keeps the plane unchanged.

## Why

On an iPhone the plane squeezed its options into three thin columns of small words, broken mid-word, beside the question's other choices drawn at full size, so the chart took more room than the options it showed.

## Where it lives

src/shared/tradeoffChart.ts (`levelsLine`, which `scatterChart` adds to each mark), src/renderer/src/plugins/frames/frameStylesheet.ts (the tradeoff chart's `@container (max-width: 480px)` block and the `data-inf-tradeoff-level` pips), frames/tradeoffBarsStyle.ts (the bar names' look), the iPhone's and Android's CardHost.generated.js made from them, docs/card-authoring.md ("The tradeoff chart"), docs/ios.md (the `card-questions` part), the design skill's ResponseCard.prompt.md, tests/browser/card-tradeoff-narrow.test.tsx with its browser home, and the phone journey's `card-questions` part (PhoneJourney+CardQuestions.swift, tests/helpers/phoneCrewCards.ts)

## Checked against upstream

Upstream main e217a3e23 and v0.8.18 have no `levelsLine` or `data-inf-tradeoff-levels`. Their frameStylesheet.ts, under the same `@container (max-width: 480px)`, still turns a narrow plane's tags into small words beside the option's and hides its ring, and their docs/card-authoring.md still says so.

Upstream has not changed src/shared/tradeoffChart.ts since the recorded sync point. Its frameStylesheet.ts commits since then (2469f290c, 68cfa37ed, 2333347c3) leave the narrow block alone; 2469f290c moves the stylesheet's left and right margins to logical properties so card frames mirror right to left.

## For the merge

Keep, unless upstream lists a narrow chart's options itself; then keep upstream's and drop this one. Through a conflict in frameStylesheet.ts, keep the listed block's logical properties (`padding-inline-start`, `margin-inline-start`), which already mirror right to left as 2469f290c asks, and regenerate the phone CardHost.generated.js copies with `scripts/generate-phone-cards.ts` rather than merging them.
