# Task keys written with the project's name

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `1b3d454d7` `4f5ce2d05` `7709526fb` `c6cef3e42` `deb2f429f`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

An Appearance switch in Settings, below the theme tiles and off by default, draws every task key with the project's name, such as lighthouse-4 instead of LIGH-4. Stored keys never change, and either form finds its task.

## Why

The captain tells tasks of several projects apart at a glance.

## Where it lives

src/shared/taskKeys.ts, src/renderer/src/settings/AppearanceTab.tsx, src/core/storage/projectKeyNames.ts, src/renderer/src/app/taskKeyNames.ts, src/renderer/src/design/panel/TaskKey.tsx, src/renderer/src/cards/TaskKey.tsx, docs/task-keys.md

## Checked against upstream

No upstream file handles project key names. Adjacent: 7b3df1d00 annotates a selected task key or link on a card.

## For the merge

Keep. TaskKey.tsx is a conflict file. 4f5ce2d05 also raised crewPrograms.test.ts's whole-file timeout to 15 s; upstream's per-test COMBINE_BUDGET is the same fix, so the whole-file setting is dropped (by the upstream merge c8823ea9c, named in the catch-up entry) and docs/test-cohorts.md takes upstream's row.

On Appearance, this switch and upstream's Show views side by side on wide windows and Group crew animation by project sit below the theme tiles, so the tiles still show at the smallest window, with two projects or more too; upstream keeps both of its switches above them.
Keep that order in AppearanceTab.tsx and in the Appearance list of docs-site's settings page in every language when upstream changes any of them.

A project's name and number is read as a stored key by `storedKeyNamedIn` in src/core/storage/projectKeyNames.ts, which `TaskStore.byKey` calls: upstream's size check refuses a change that grows a code file past 1,800 lines, and src/core/storage/taskRecords.ts reached it after the merge of upstream's v0.8.20.
