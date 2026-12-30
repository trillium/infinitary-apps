# A connected program moves a started task onto an account and model the captain names

- Status: kept (compared with upstream v0.8.23 6808758448)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships a move of a started task onto a named account and model that never reroutes
- Forwarded: no
- Present in the tree: `src/core/orchestrator/fork_moveStartedTask.ts` `src/core/connector/fork_moveTaskTool.ts` `src/core/connector/fork_moveTaskTool.test.ts`

## What

The connector serves `move_task`: a program names a started task, an account of the computer it runs on and, to change it, a model. The account is checked as a launch checks it, the task is asked onto it (`shape.account_ask`), and the engine's own account switch or model move reopens it there. The answer says whether the move ran (`yes`, `already`, `after_turn`) and whether the crewmate is working, idle or held. A refusal changes nothing, and a move the engine refuses after the ask was written takes the ask back. With `admin_force`, from a program holding `adminForce`, the move goes past the account's pause, Use on and Use when for that task alone.

## Why

The captain asked for two idle tasks an account's rules held to go "onto account one with Fable on the Ultra", and for a force that passes the account's agent cap without raising it. `start_task` refuses started work, and the account switch refuses a task asked onto another account.

## Where it lives

src/core/orchestrator/fork_moveStartedTask.ts, src/core/connector/fork_moveTaskTool.ts, src/core/connector/connectorTools.ts, src/core/connector/homeConnector.ts, src/core/connector/newTaskTool.ts (`assertMayForce`), src/core/services.ts (`connectorTaskMoves`), docs/connector.md ("Moving a started task")

## Checked against upstream

Upstream moves a started task between accounts on the captain's click or a run-out, and between models from the record's menu; it has no per-task account ask and no connector.

## For the merge

Keep. It calls `TaskMoves.requestMove`, `runMove` and `switchAccount`, `TaskPlacement.accountNamed` and `TaskService.updateFields`: carry an upstream change to any of them into `moveStartedTaskOn`.
