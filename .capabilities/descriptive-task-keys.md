# Task keys written with the project's name

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `1b3d454d7`
- Upstream change: none

## What

Task keys are written with the project's name, such as FORK-135, with a chosen key name per project.

## Why

The captain tells tasks of several projects apart at a glance.

## Where it lives

src/core/storage/projectKeyNames.ts, src/renderer/src/app/taskKeyNames.ts, src/renderer/src/cards/TaskKey.tsx, docs/task-keys.md

## Checked against upstream

No upstream file handles project key names. Adjacent: 7b3df1d00 annotates a selected task key or link on a card.

## For the merge

Keep. TaskKey.tsx is a conflict file.
