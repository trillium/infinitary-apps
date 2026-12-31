# A task a Use when or Use on limit holds waits and says why

- Status: partly superseded (compared with upstream release v0.8.24 4bba6f4b7)
- Commits: `263613ee9` `cc1a1cf61` `fdd9c1d8a` `5db837ffe`
- Upstream change: `64f3a0a2e` `30570ec47`
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/placed/automaticPlacement.limits.test.ts` `src/core/routing/router.levels.test.ts`

## What

Routing counts a model as left to a task, or as kept out by a limit, only when a task naming no model could be routed to it: a pinned model, or one placed at the task's level or a level it falls back to (`pickable` in `Router.inputFor`, read through `fallbackRank`); on a computer that runs work a model is judged by its level too, with the models the computer's limits leave out read in (`limitedThere`). `useOnOnly` and `useWhenOnly` then hold a task whose usable models a limit keeps out even while another account serves models on no level, so a This computer task held by a Use when rule waits with the time the rules next allow it and starts by itself then, and a Use on hold says its own wait instead of a failed start. Automatic placement builds each computer's pool for the task it places (upstream's `poolFor` and `factsFor`; `ruledThere` in accountChoice.ts, shared with `PlacedAccounts.served`, gives what Use when rules out) and names the limit when every computer refused only for want of a model and its route names one (`LimitHold`, `routeLimit`, `limitHold` in placementEngine.ts): Use when first, with its soonest time, then Use on, naming the project to add to an account's Use on, with the same wait and remedy a This computer start gives. A queued start says that wait ahead of the Automatic wait (`heldForUseOn` on `AutomaticWait.limited`, in queuedStarts.ts), a named model a limit holds gets the limit's wait instead of the named-model question, and Automatic stops choosing This computer on every retry while a limit holds the task (`runtimeDefault`). An account set to selected projects on a computer that runs work now takes those projects when Automatic chooses.

## Why

Routing counted models a task could never take, so one model on no level made a held task fail instead of waiting; Automatic built its pools for no task and knew no limit, so a held task got a generic or named-model wait, its timeline gained an "Automatic chose This computer" note every couple of seconds, and a selected-projects account on a computer that runs work served nothing.

## Where it lives

src/core/routing (router.ts, placementEngine.ts, router.levels.test.ts, placementEngine.test.ts), src/core/placed (automaticPlacement.ts, placedAccounts.ts, automaticPlacement.limits.test.ts, automaticPlacement.tool.test.ts), src/core/computers/accountChoice.ts, src/core/orchestrator (queuedStarts.ts, starts.ts, starts.automatic.test.ts), docs/use-when.md, docs/subscriptions-tab.md, docs/helper.md; it reads, without editing, `limitWaitFor` in useOnHold.ts and the waits in src/shared/placement.ts that the Use when entry (use-when-rules.md) owns

## Checked against upstream

Upstream v0.8.24's 30570ec47 holds Automatic placement on a computer that runs work for Use on, with its own pool, `useOnOnly` wait and levels, and the fork takes those. It has no `useWhenOnly`, `ruledThere`, `limitedThere`, `LimitHold`, `routeLimit` or `limitHold`, so the Use when wait, with its time, is the fork's.
Upstream's 64f3a0a2e (one action gate and automatic reviewer for every model) removes the Crew actions limit from routing: every model takes crew work in every mode, and the gate asks before each action. fdd9c1d8a's Crew actions wait is replaced by it and is gone from the fork: the `approvalOnly` limit, the `crewMode` option, the wait's words and the test cases for them.

## For the merge

Keep the Use when wait, and `ruledThere`, `limitedThere`, `pickable` and `AutomaticWait.limited`; Use on's own pool, wait and levels are upstream's. Restore nothing of the Crew actions wait, in routing or beside it: a rule that lets go of a conversation because its model is not Claude's while Crew actions is not Full access stops the turn before upstream's gate can ask, so the task reads Started and no approval card appears (action-gate.spec.ts and integration-crew-mode.spec.ts fail on it).
In router.ts's `inputFor`, keep `bucket`, `pickable`, `noneLeft` and `useWhenOnly`. In queuedStarts.ts, keep the limit's line above upstream's `useOnOnly` one.
