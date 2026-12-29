# A connected program starts a new task and its crewmate

- Status: kept (compared with upstream main a5f3b9c006)
- Commits: `8a84026cb` `65de5f247`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/connector/newTaskTool.ts` `src/core/connector/newTaskTool.test.ts` `docs/connector.md`

## What

The connector serves `new_task` under the run ability: it files one task from a title, a goal, the captain's words, a project name and optionally a computer, starts a crewmate on it through `TaskIntake.commission` as the first mate's own spawn does, and answers with the new task's key. The first mate takes no turn, so a task can start while it cannot answer.

With `account` beside `computer`, `new_task` files the task onto one account of that computer after the crew's own check (`commissionAccountAsk`), and `start_task` pins a filed task that has not started to an account and a computer and starts it (`launchTaskOn`), both by the first mate's `update_task` `account` checks (docs/helper/fork_task-own-account.md).

## Why

The captain asked for an MCP tool that launches agents as if Infinitary itself had, since a connected program could only start, stop and queue tasks that already existed.

## Where it lives

src/core/connector/newTaskTool.ts, src/core/connector/connectorTools.ts (the tool and `ConnectorHost.startTask`), src/core/connector/homeConnector.ts, src/core/services.ts (`startTask`, `launchTask`), src/core/connector/fork_startTaskTool.ts, src/core/orchestrator/fork_launchTask.ts, src/core/orchestrator/fork_taskAccountAsk.ts, docs/connector.md ("Starting a task")

## Checked against upstream

Upstream has no connector, so no program starts a task there.

## For the merge

Keep. It rides on the connector entry (axi-connector.md) and on `TaskIntake.commission`; carry any change to that function's input here.
