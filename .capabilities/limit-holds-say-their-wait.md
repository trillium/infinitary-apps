# A task a Use when or Use on limit holds waits and says why

- Status: partly superseded (compared with upstream main a5f3b9c006 and release v0.8.19 ac237236f)
- Commits: `263613ee9` `cc1a1cf61` `fdd9c1d8a` `30bda2cac`
- Upstream change: `64f3a0a2e`
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/placed/automaticPlacement.limits.test.ts` `src/core/routing/router.levels.test.ts`

## What

Routing counts a model as left to a task, or as kept out by a limit, only when a task naming no model could be routed to it: a pinned model, or one placed at the task's level or a level it falls back to (`pickable` in `Router.inputFor`, read through `fallbackRank`); on a computer that runs work every model in its pool counts. `useOnOnly` and `useWhenOnly` then hold a task whose usable models a limit keeps out even while another account serves models on no level, so a This computer task held by a Use when rule waits with the time the rules next allow it and starts by itself then, and a Use on hold says its own wait instead of a failed start. Automatic placement builds each computer's pool for the task it places (`withPool`, `limitsThere` in accountChoice.ts, shared with `PlacedAccounts.served`) and names the limit when every computer refused only for want of a model and its route names one (`LimitHold`, `routeLimit`, `limitHold` in placementEngine.ts): Use when first, with its soonest time, then Use on, naming the project to add to an account's Use on, with the same wait and remedy a This computer start gives. `CrewStarts` says that wait ahead of the Automatic wait (`limitWaitFor`), a named model a limit holds gets the limit's wait instead of the named-model question, and Automatic stops choosing This computer on every retry while a limit holds the task (`runtimeDefault`). An account set to selected projects on a computer that runs work now takes those projects when Automatic chooses.

## Why

Routing counted models a task could never take, so one model on no level made a held task fail instead of waiting; Automatic built its pools for no task and knew no limit, so a held task got a generic or named-model wait, its timeline gained an "Automatic chose This computer" note every couple of seconds, and a selected-projects account on a computer that runs work served nothing.

## Where it lives

src/core/routing (router.ts, placementEngine.ts, router.levels.test.ts, placementEngine.test.ts), src/core/placed (automaticPlacement.ts, placedAccounts.ts, automaticPlacement.limits.test.ts, automaticPlacement.tool.test.ts), src/core/computers/accountChoice.ts, src/core/orchestrator (starts.ts, starts.automatic.test.ts), docs/use-when.md, docs/subscriptions-tab.md, docs/helper.md; it reads, without editing, `limitWaitFor` in useOnHold.ts and the waits in src/shared/placement.ts that the Use when entry (use-when-rules.md) owns

## Checked against upstream

Upstream main a5f3b9c006 and v0.8.19 have no `useWhenOnly`, `withPool`, `limitsThere`, `LimitHold`, `routeLimit` or `limitHold`, and their router's `inputFor` has no `pickable` (upstream's own `pickable` in placementEngine.ts, which the fork keeps, reads a placement row's rejections and is a different check). Upstream's router still sets `useOnOnly` only when no model at all is left, so one model on no level leaves it unset; its Automatic placement builds each computer's pool with no task, so a selected-projects account there serves nothing, and its `runtimeDefault` checks no limit.
Upstream's 64f3a0a2e (one action gate and automatic reviewer for every model) removes the Crew actions limit from routing: every model takes crew work in every mode, and the gate asks before each action. fdd9c1d8a's Crew actions wait is replaced by it and is gone from the fork: the `approvalOnly` limit, the `crewMode` option, the wait's words and the test cases for them.
Upstream's other commits in the same files do other work: d9a501e5c words every Automatic wait in the person's language and passes the whole wait to `waitForPlacement`, 3f6883e71 reads every computer's accounts in one shape (`heldThere` becomes `heldBySignIn`), b8b7e9c9e adds `waitRejections` for a room wait, and f7c00bda0, b90a035de, a794d5c9d, 7862faf2b and 65f2c3152 edit other parts of these files.

## For the merge

Keep the Use when and Use on waits. Restore nothing of the Crew actions wait, in routing or beside it: a rule that lets go of a conversation because its model is not Claude's while Crew actions is not Full access stops the turn before upstream's gate can ask, so the task reads Started and no approval card appears (action-gate.spec.ts and integration-crew-mode.spec.ts fail on it).
In router.ts's `inputFor`, keep `bucket`, `pickable`, `noneLeft` and the new `useOnOnly` and `useWhenOnly`. In starts.ts, say the limit's wait first and use d9a501e5c's `waitForPlacement(taskId, ignoreAsk, wait)`; use `MODEL_WAIT` where the reconcile returns a limit; check room in `limitHold` with b8b7e9c9e's `waitRejections`. In accountChoice.ts and placedAccounts.ts, keep both sides' imports and put `limitsThere` beside upstream's `heldBySignIn`. In helper.md, keep the two `limitHold` sentences beside upstream's saved-wait and `waitRejections` sentences.
