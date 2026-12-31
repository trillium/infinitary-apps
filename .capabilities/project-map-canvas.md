# The project map as a canvas on the task board, stable while it rechecks

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: `e5677ed3c`
- Upstream change: none
- Present in the tree: `src/panels/now/fork_map/` `src/shared/fork_projectCanvas/` `src/core/projectStages/fork_canvas.ts` `src/shared/personal/fork_projectCanvasContracts.ts` `src/renderer/src/plugins/point/fork_projectMapPointing.ts` `src/shared/contract-changes/project-map-canvas.md` `tests/e2e/fork_project-map.spec.ts`

## What

A Map view on the task board, a tab beside the board's other views, behind the Project map setting.
Every project stands in the stage it works toward with a dashed wire to its goal; a project opens into a frame for each stage with its gates, their results, the tasks under them and finished work in stacks that open in place.
The home lays the canvas out and draws it, answers from what is stored at once, and measures how far the main line moved since each result in the background; the view keeps the last drawing up and swaps the new one in with the camera and the chosen box where they were.
Find works across both levels, the keyboard reaches everything, and the first mate opens the view (`show-project-map`) or draws the map on a card (`project.canvas`).

## Why

The captain asked to see each project against its goal as a canvas, and that it stay stable while it is being rechecked.

## Where it lives

The view is `src/panels/now/fork_map/` (the view, its camera, Find, the arrows, the stack motion, and under `vendor/` the camera, stepping and stack motion copied from Glimmervoid, MIT, named in `NOTICE`).
The boxes, the drawing and the read's helpers are `src/shared/fork_projectCanvas/`; the home's service and its kept measures are `src/core/projectStages/fork_canvas.ts`; the panel's types are `src/shared/personal/fork_projectCanvasContracts.ts`; the window's answer to the first mate's pointing is `src/renderer/src/plugins/point/fork_projectMapPointing.ts`.
The fork's own `src/shared/cardDiagram.ts` gains the canvas drawing (`drawCanvasDiagram`, and a diagram block's `canvas` field, which lifts the 750-unit cap), and `src/core/projectStages/` gains the store's change callback and `commitCounts`.
The words are English only (`.capabilities/english-only/messages.txt`), and the docs site section is `projects.md#the-project-map`.

## Checked against upstream

Upstream v0.8.23 6808758448 keeps no release stages and draws no project canvas; its architecture maps (`.architecture.json`, the change view in a change's story) draw a project's parts and links, never its stages or gates. The fork's card canvas (`card-body-canvas.md`) pans and zooms a card's own page and shares no code with this.

## For the merge

Keep. Small hooks sit in upstream's `src/panels/now/cards/board.tsx` (the Map tab, its body, the focus ask and the kept place), `boardTiles.ts` (the `map` view), `board.css`, `panel.tsx` (the command's refusal), `manifest.json` (the read and the command), `src/shared/reads.ts` and `reads.test.ts` (`projects.map`, whose arguments are the fork's `fork_projectCanvas/readArgs.ts`, so reads.ts stays light for the phone card bundles), `src/shared/personal/panelReadNames.ts`, `src/shared/personal/contracts.ts` and `manifest.ts`, `src/shared/vocabulary.ts`, `src/shared/events.ts` (two events), `src/shared/appPanelWords.ts`, `src/shared/panelSettings.ts`, `src/shared/panelChanges.ts`, `src/core/services.ts`, `src/core/pi/appReads.ts` (`project.canvas`), `src/renderer/src/plugins/builtin/index.ts`, `src/shared/ipc.test.ts` and `scripts/home-only-ledger.ts` (the new requests), `biome.json` (the copied files left unlinted, and two integration tests), `tsconfig.web.json` (the stand-in facts the Map view's browser test shares with the home's tests), `scripts/second-copies-ledger.ts` (the map's gate is no task hold), `tests/e2e/desktop-suites.ts` (the two journeys' lane), `tests/e2e/task-board.spec.ts` (its seed turns Project map off, since the Map tab is one more view than the one row that journey reads holds at its width; `fork_project-map.spec.ts` reads the row with the tab), `vitest.config.ts` (the browser project's `forkPanelSheets()`, which lets upstream's board tests load the Map view's stylesheet; `docs/testing/fork_panel-sheets.md`) and `NOTICE`; keep each when upstream edits those files.
The first mate's new lines have their revision note in `src/core/prompts/contract-revisions/project-map-canvas.md`.
Regenerate `docs/contract.json`, the personal workspace's types and `scripts/phone-card-modules.generated.json` after the merge.
