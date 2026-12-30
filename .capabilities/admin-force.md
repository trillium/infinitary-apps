# A chosen program can force a launch past an account's gates

- Status: kept (compared with upstream v0.8.23 6808758448)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships a captain-authorized override of an account's pause and rules for one launch
- Forwarded: no
- Present in the tree: `src/core/computers/fork_accountAsk.ts` `src/core/connector/fork_adminForce.test.ts` `docs/helper/fork_admin-force.md`

## What

`new_task` and `start_task` take `admin_force`, refused unless the program's service holds `adminForce` in `connector.json`. It goes past the named account's pause, Use on and Use when for that task alone, changing no setting. Sign-in and withholding checks still hold.

## Why

The captain asked for an admin force parameter: when they order a launch, the account's gates do not stop it.

## Where it lives

src/core/computers/fork_accountAsk.ts, src/core/computers/fork_launchOn.ts, src/core/routing/accountRouter.ts (`AccountSelector`), src/core/connector/newTaskTool.ts, src/core/connector/fork_startTaskTool.ts, src/core/connector/store.ts, docs/helper/fork_admin-force.md

## Checked against upstream

Upstream has no per-task account ask and no override of an account's pause or rules.

## For the merge

Keep. A new gate an account can hold belongs in `AccountSelector.forced` or is meant to stop a forced task.
