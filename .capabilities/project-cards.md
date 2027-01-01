# A card of its own for each project

- Status: kept (compared with upstream release v0.8.24 4bba6f4b7)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/panels/fork_projects/` `src/renderer/src/plugins/point/fork_openProject.ts` `src/renderer/src/app/fork_projectCardRows.ts` `src/renderer/src/app/fork_projectCardsState.ts` `src/renderer/src/settings/fork_ProjectCardsRow.tsx` `src/shared/fork_projectCards.ts` `src/shared/fork_projectCardsActions.ts` `src/shared/contract-changes/project-cards-switch.md` `docs/fork_project-cards.md` `tests/e2e/fork_project-cards.spec.ts`

## What

A Projects panel in the right rail lists the projects with open work, the one with the most waiting on you first, and a wide card for each project gathers what waits on you (with Open card), what is working, the three open tasks that hold the most work back, what is queued or in the backlog with its wait, and what finished in the last 7 days. A project's head has its counts and Focus on this project, Open on task board and Ask about it. The card opens from the panel (also the iPhone's Panels tab), from Open <project> rows in command search, and from a click or Enter on the project part of a task key. While a card is open the window is focused on its project, and Hide lets go of a focus the card set unless it changed since. A Project cards switch in Settings → General, on by default, turns it all off.

## Why

The Tasks panel and the task board list every project together, so no place shows one project whole. The captain asked for a card to go to for the actual project.

## Where it lives

src/panels/fork_projects (manifest, panel, card, grouping), whose panel id is `projects`: a folder the fork adds carries the `fork_` prefix, which a panel's id may not hold, so `FORK_FRAME_PANELS` in src/shared/plugins/frameLib.ts and `FORK_PANEL_DIRS` in scripts/generate-messages.ts name the folder, and src/core/personal/fork_appPanels.test.ts holds the two together.
src/shared/surfaces.ts (the folder and its gate), src/core/personal/appPanelsServed.ts and src/renderer/src/plugins/builtin/index.ts (the gate on each side), src/core/storage/settingsStore.ts, the `inf:settings:project-cards` channels and their handlers in src/core/dispatcher/fork_handlers.ts (the switch), src/shared/fork_windowApi.ts and src/preload/fork_api.ts (the window's three calls), src/shared/fork_projectCardsActions.ts (the catalog line), src/renderer/src/settings/fork_ProjectCardsRow.tsx (the row), src/renderer/src/app/fork_projectCardsState.ts (the switch as the window last read it), src/renderer/src/plugins/point/fork_openProject.ts, src/renderer/src/app/fork_projectCardRows.ts and src/renderer/src/cards/TaskKey.tsx (the ways in and the focus), `point.openBoard` in src/shared/personal/contracts.ts, src/renderer/src/plugins/panelPoint.ts and src/renderer/src/frameRealm/panelProps.ts, docs/fork_project-cards.md, and the catalog words, English only (`.capabilities/english-only/messages.txt`).
The journey is tests/e2e/fork_project-cards.spec.ts and the iPhone part is `project-cards` (ios/Infinitary/InfinitaryUITests/fork_PhoneJourney+ProjectCards.swift).
tests/fork_phone-project-cards.test.ts reads what the phone test home serves a phone once the switch is on; docs/test-cohorts/fork_project-cards.md has its budget.

## Checked against upstream

Upstream v0.8.24 4bba6f4b7 has no project card and no Projects panel: its app panels are Activity, Tasks, Knowledge, Automation and Batches. Its task board narrows to one project by its chip and pages five tiles a lane, which the card reuses.
It draws task keys in the conversation's words too; the window draws those keys, so their project part opens the project's card as any other key the window draws.

## For the merge

Keep. Regenerate `docs/contract.json`, the personal-panel environment and the compiled messages after the merge.
Small hooks sit in upstream's files; keep each when upstream edits them:
`BUILTIN_FRAME_PANELS`, `FORK_FRAME_PANELS` and `builtinPanelSource` in src/shared/plugins/frameLib.ts, and the folder test's one line in src/core/personal/appPanels.test.ts that reads a `fork_` folder as its panel's id;
`APP_PANEL_PREFIXES` and `panelMessagesPath` in scripts/generate-messages.ts;
the `projects` entry and the `project-cards` gate in src/shared/surfaces.ts, and the gate's line in `appPanelGates`, `GateSources` and `watchAppPanels` (src/core/personal/appPanelsServed.ts), in src/core/orchestrator/homeFirstmate.ts, src/core/pi/appTools.ts and `startGatedPanels` (src/renderer/src/plugins/builtin/index.ts);
the panel's title and command words in src/shared/appPanelWords.ts;
the switch's channels in src/shared/channels/settings.ts and src/shared/ipc.ts, its push in src/shared/viewPushes.ts, its refusal for an older first mate in src/main/view/viewBackend.ts, its read in src/renderer/src/app/store.ts and src/renderer/src/plugins/reads/appExecutor.ts, and its lines in src/shared/panelSettings.ts, panelChanges.ts, panelChangePlace.ts and appearanceActions.ts;
`SplitKeyLink`'s project-part branch in src/renderer/src/cards/TaskKey.tsx, `taskKeyGesture` in src/renderer/src/cards/taskLinks.ts, and the Open rows spread in src/renderer/src/app/CommandSearch.tsx.
The docs site says what a key's project part opens in "Which project a card is about" (docs-site/src/content/docs/cards-and-decisions.md and each shipped language's page): keep the fork's three sentences when upstream edits that section, and stamp each language again.
Its Settings switch, `project-cards`, is drawn by `ForkGeneralRows` (src/renderer/src/settings/fork_GeneralRows.tsx) and has its place in `forkGeneralPlaces` (src/shared/fork_settingsPlaces.ts), in the same order, which tests/settings-place-coverage.test.ts holds to the rows drawn; neither adds a line to upstream's General tab or its places.
`appPanelGates` always answers the `project-cards` gate, which upstream's src/core/runbooks/runbooks.scanReads.test.ts lists in the gates it expects; keep it there when upstream edits that test.
A journey launch and the phone test home save the switch off (`seedProjectCardsOff` in tests/e2e/hatsOff.ts, called from tests/e2e/launch.ts and tests/helpers/phoneHome.ts), so only the journey that names `projectCards: true` and the phone part that sends `project-cards-on` see the panel; keep both calls, or upstream's journeys meet a panel they do not expect.
