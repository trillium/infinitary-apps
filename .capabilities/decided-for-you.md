# Decided for you, a list of a task's decided entries

- Status: kept (compared with upstream main a5f3b9c006 and release v0.8.20 205dcebba)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

A task's card shows a closed Decided for you row inside Details, and the iPhone's task record shows the same row: the routine calls its crewmate made itself under Just handle it, newest first, each with its question, choice, why and how to change it. A reply in the task's Crewmate tab changes a call: the crewmate records the new choice under the same question, and the later entry replaces the earlier. The crewmate's brief and each decided note's answer tell it to carry the list in its final report and in the change's story as a free Decided for you section. The list stays on the task, with no card and no line in the morning digest.

## Why

The captain asked that the crew make the basic decisions and come back only with the harder ones; the list is how they see and change what it decided.

## Where it lives

src/shared/fork_decided.ts, src/shared/tasks.ts, src/core/tasks/taskDetail.ts, src/core/tasks/timelineCompaction.ts, src/core/orchestrator/reportIntake.ts, src/core/orchestrator/fork_decisionReason.ts, src/renderer/src/plugins/builtin/record/record.frame.js, src/renderer/src/plugins/builtin/record/record.html, src/renderer/src/plugins/builtin/record/recordWords.ts, ios/Infinitary/InfinitaryApp/PhoneTaskRecord.swift, ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneWork.swift, docs/fleet.md, src/shared/contract-changes/decided-for-you.md, src/core/prompts/contract-revisions/decided-for-you.md and release-notes/changes/decided-for-you-list.json.

## Checked against upstream

Upstream has no decided entry and no Just handle it, so it has no such list.

## For the merge

Keep. The list's code sits in `fork_decided.ts`, which the fork owns, with small hooks in upstream's `tasks.ts`, `taskDetail.ts`, `reportIntake.ts` (the `noteProgress` wrapper that hands back the list), `PhoneTaskRecord.swift`, `PhoneWork.swift`, `timelineCompaction.ts` (the `decidedFolded` keep: dropped in a merge, it silently loses older decided calls), `record.frame.js`, `record.html` and `recordWords.ts`.
