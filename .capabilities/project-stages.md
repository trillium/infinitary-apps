# Each project keeps a release goal, gates and results on one shared ladder

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `bf82e9107` `1958edeb6` `d221f14f7` `716543c50` `842de5857` `d44eb0269` `0bb6c21d0` `0e1c0d83e` `28845ef72` `b2dc754d0` `6a1bd7405` `752961861`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/shared/projectStages.ts` `src/shared/projectStageActions.ts` `src/shared/channels/projectStages.ts` `src/core/projectStages/` `src/core/dispatcher/projectStagesHandlers.ts` `src/renderer/src/settings/ProjectMapRow.tsx` `docs/project-stages.md` `src/shared/contract-changes/project-stages.md`

## What

One shared release ladder of five stages and seventeen gates, a goal and track for each project, gate results kept as history, and a stage computed from them.
The first mate reads and changes it through the `project-stages` and `project-map` catalog lines, and a crewmate records a gate result with the `gates` command, which a task on another computer sends to the home as a work request.
A Project map switch in Settings, General, is on by default.

## Why

The captain could not see where a project was heading or which quality steps stood between it and each release stage.

## Where it lives

src/core/projectStages (store, service, task linker, crew tool), src/shared/projectStages.ts, src/shared/projectStageActions.ts, the `inf:project-stages` and `inf:settings:project-map` channels, src/renderer/src/settings/ProjectMapRow.tsx, docs/project-stages.md, small hooks in `src/core/storage/settingsStore.ts` (`prefixed`), `src/shared/workTools.ts`, `src/core/helper/toolCallbacks.ts`, `src/shared/thisMac.ts`, the `projectMap: "project-stages"` line in `HOME_TAKES_BY_NAME` (`src/shared/homeTakes.ts`), `src/core/dispatcher/repositoryMove.ts` (`carryMap`) and `src/core/pi/appReads.ts` (`project.map`), and the catalog words, English only (`.capabilities/english-only/messages.txt`).

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 keep no release stages, gates or goals.

## For the merge

Keep. Small hooks sit in upstream's services.ts, dispatcher.ts, actions.ts, ipc.ts, crewToolHooks.ts, crewmateTaskTools.ts, appToolRegistry.ts, GeneralTab.tsx, repositoryMove.ts (the `carryMap` call) and appReads.ts (the `project.map` read); keep each when upstream edits those files.
Regenerate `docs/contract.json` and the phone files after the merge.
Keep `fromProjectId` and `toProjectId` as `"moved"` in `LASTING_KEYS` (scripts/timeline-readers.ts, upstream's since v0.8.23): the task linker reads them off a committed `moved` line, a kind that never folds.
