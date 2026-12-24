# A card of its own for each project

- Status: kept (compared with upstream main a5f3b9c006 and release v0.8.20)
- Commits: this change
- Upstream change: none
- Present in the tree: `src/panels/projects/` `src/renderer/src/plugins/point/openProject.ts` `src/renderer/src/app/projectCardRows.ts` `src/renderer/src/projects/projectCardsState.ts` `src/renderer/src/settings/ProjectCardsRow.tsx` `src/shared/projectCards.ts` `src/shared/projectCardsActions.ts` `src/shared/contract-changes/project-cards-switch.md` `docs/project-cards.md`

## What

A Projects panel in the right rail lists the projects with open work, the one with the most waiting on you first, and a wide card for each project gathers what waits on you (with Open card), what is working, the three open tasks that hold the most work back, what is queued or in the backlog with its wait, and what finished in the last 7 days. A project's head has its counts and Focus on this project, Open on task board and Ask about it. The card opens from the panel (also the iPhone's Panels tab), from Open <project> rows in command search, and from a click or Enter on the project part of a task key. While a card is open the window is focused on its project, and Hide lets go of a focus the card set unless it changed since. A Project cards switch in Settings → General, on by default, turns it all off.

## Why

The Tasks panel and the task board list every project together, so no place shows one project whole. The captain asked for a card to go to for the actual project.

## Where it lives

src/panels/projects (manifest, panel, card, grouping), src/shared/surfaces.ts and src/shared/plugins/frameLib.ts (the folder and its gate), src/core/personal/appPanelsServed.ts and src/renderer/src/plugins/builtin/index.ts (the gate on each side), src/core/storage/settingsStore.ts and the `inf:settings:project-cards` channels (the switch), src/shared/projectCardsActions.ts (the catalog line), src/renderer/src/settings/ProjectCardsRow.tsx (the row), src/renderer/src/plugins/point/openProject.ts, src/renderer/src/app/projectCardRows.ts and src/renderer/src/cards/TaskKey.tsx (the ways in and the focus), `point.openBoard` in src/shared/personal/contracts.ts, src/renderer/src/plugins/panelPoint.ts and src/renderer/src/frameRealm/panelProps.ts, docs/project-cards.md, and the catalog words, English only (`.capabilities/english-only/messages.txt`).

## Checked against upstream

Upstream main a5f3b9c006 has no project card or Projects panel; its task board narrows to one project by its chip and pages five tiles a lane, which the card reuses.

## For the merge

Keep. Regenerate the phone contract, `docs/contract.json`, the personal-panel environment and the compiled messages after the merge. Keep the phone test home's `seedProjectCardsOff(userData)` call in `tests/helpers/phoneHome.ts`, before its core boots, as `seedCheatsheetOff` is kept. Its Settings switch, `project-cards`, has its place in src/shared/settingsPlaces.ts (General, after `crew-finishes-declared`), which tests/settings-place-coverage.test.ts holds to the rows drawn. `appPanelGates` always answers the `project-cards` gate, which upstream's src/core/runbooks/runbooks.scanReads.test.ts lists in the gates it expects; keep it there when upstream edits that test. Two upstream hooks stay small on purpose: `SplitKeyLink`'s project-part branch in src/renderer/src/cards/TaskKey.tsx and the Open rows spread in src/renderer/src/app/CommandSearch.tsx.
