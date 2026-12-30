# A task launches on the account and the computer the captain names

- Status: kept (compared with upstream v0.8.23 6808758448)
- Commits: `82b755aa9` `03db17d70` `8b00e0ba7` `65acebb88` `fc910a02c`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships a per-task account and computer pin that never reroutes
- Forwarded: no
- Present in the tree: `src/core/computers/fork_accountAsk.ts` `src/core/computers/fork_launchOn.ts` `src/core/orchestrator/fork_taskAccountAsk.ts` `docs/helper/fork_task-own-account.md`

## What

The first mate's `update_task` takes `account` (login email, Settings name or id; `any` clears it) beside `runs_on`. With `start_now` it launches the task on that account of that computer. A paused, signed-out, withheld or rule-skipped account, one that lacks the task's model, and an unknown or unreachable computer are refused with what passes, and nothing is chosen in their place. The ask is kept on the record as `shape.account_ask`. `AccountSelector` reads only that account for the task, and run-out moves, account switches, computer moves and a `runs_on`-only change refuse or hold a pinned task.

## Why

The captain asked: "We also imperative need the 'launch X task on Y account on Z machine' in Infinitary".

## Where it lives

src/core/computers/fork_accountAsk.ts, src/core/computers/fork_launchOn.ts, src/core/orchestrator/fork_taskAccountAsk.ts, src/core/routing/accountRouter.ts (`AccountSelector`), src/core/orchestrator/taskPlacement.ts, src/core/orchestrator/firstmateTaskTools.ts, src/core/tasks/taskFieldEdits.ts, docs/helper/fork_task-own-account.md

## Checked against upstream

Upstream picks an account per start by preference and room, and a run-out move may carry a task to another account; it has no per-task account ask.

## For the merge

Keep. Carry any upstream change to `AccountSelector`, `runOutTarget`, `TaskPlacement` or the account switch into the hooks named here.
