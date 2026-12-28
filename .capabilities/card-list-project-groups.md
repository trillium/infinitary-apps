# The card list groups its rows by project, and a web view page keeps its own project pick

- Status: kept (compared with upstream main 706e9a6e1)
- Commits: `9fe0cbfb0` `eab5bd42e`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/renderer/src/app/stage/cardListGroups.ts` `src/renderer/src/app/projectFocus.webView.test.ts`

## What

Once the card list's rows are about two projects or more, they sit under a heading per project with its count, the project with the stack's first card first and each group in the stack's order. A card sits under its task's project; a first mate card about no task sits under the first project its row names (`Card.projects`), and one that names none sits under No project. A list about one project draws no headings. The keys and the paging commands step through the rows in the order they are drawn, and stepping to a group's first row brings its heading into sight. The resting list and the list column beside a card group the same way.

A page the web view serves keeps its own project pick in the browser's storage (`infinitary.webView.projectFocus`), so a reload keeps it and the Mac's window keeps its own. Before this a page's pick was lost on a reload.

## Why

With several projects' cards waiting, the list mixed them, and a person reading it in a browser could not see one project's cards together or keep the filter they picked.

## Where it lives

src/renderer/src/app/stage (cardListGroups.ts, CardList.tsx, CardLayer.tsx), src/renderer/src/app/projectFocus.ts (`pageFocus`, `boardPlaces`), the No project heading in src/shared/i18n/messages/*/ui.json and the regenerated phone files, docs/renderer.md ("The list view"), docs/project-focus.md ("In the web view"), docs/web-view.md, the design skill's CardStack.prompt.md, the docs site's cards-and-decisions page in every language, and the tests cardListGroups.test.ts, projectFocus.webView.test.ts and tests/browser/card-list-groups.test.tsx

## Checked against upstream

Upstream main 706e9a6e1 draws the card list ungrouped (no `cardListGroups`, `listGroups` or `data-card-list-group` under src/renderer) and keeps one project focus, the layout's (no `infinitary.webView.projectFocus`). Upstream's commits since the recorded sync point that meet this change do other work: 0e0cb3a00 gives the list's surface one grid whose columns its rows take as a subgrid, 88b62a474 moves the stage's slot drawing from CardLayer.tsx to drawStageSlots.tsx, and 1b8665063 adds `useHeldFocus` to projectFocus.ts.

## For the merge

Keep. In CardList.tsx, take upstream's grid (`LIST_COLUMNS`, `SPAN_ALL`, `ROWS_OF_COLUMNS`) and put the groups inside it: each `data-card-list-group` box takes `ROWS_OF_COLUMNS` so its rows keep the list's columns, and its heading, which is no subgrid, takes `SPAN_ALL` and keeps its padding, which ends where upstream's kind chip column starts. In CardLayer.tsx, keep `listOrder` and the stepping through `steppedRow` wherever upstream's version draws its two `CardList` elements. In projectFocus.ts, keep `savedFocus` and `pick` choosing by `isWebViewPage()`; `useHeldFocus` reads the same snapshot and needs no change. Keep the storage key `infinitary.webView.projectFocus` as browsers saved it. Regenerate the phone files with their scripts rather than merging them.
