# A launch names the exact allowance: one account, one computer and one model

- Status: kept (compared with upstream v0.8.23 6808758448)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships a per-task account and model pin that never reroutes
- Forwarded: no
- Present in the tree: `src/core/computers/fork_laneAsk.ts` `src/core/orchestrator/fork_lanes.ts` `src/core/orchestrator/fork_laneStop.ts` `src/core/connector/fork_usageLanesTool.ts` `docs/helper/fork_usage-lanes.md`

## What

`new_task` and `start_task` take `model` beside `account` and `computer`, and the first mate's `update_task` pins both with `account` and `override_model_id` in one call. The task then runs on that one model of that one account: starts, reopens, moves, reroutes, repairs and Claude Code's own fallback never put it on another model, it never goes on credits, and a spent allowance is waited for. `usage_lanes` lists every account and model with its buckets and whether a launch starts now. The pin is `shape.model_ask`; sessions carry `onlyModel`.

## Why

The captain asked: "how do we explicitly use an exact usage bucket from an exact subscription lane - that needs to be built".

## Where it lives

src/core/computers/fork_laneAsk.ts, src/core/computers/fork_launchOn.ts, src/core/orchestrator/fork_lanes.ts, src/core/orchestrator/fork_laneStop.ts, src/core/orchestrator/fork_launchTask.ts, src/core/orchestrator/fork_taskAccountAsk.ts, src/core/connector/fork_usageLanesTool.ts, src/core/routing/router.ts, src/core/routing/accountRouter.ts, src/core/orchestrator/starts.ts, src/core/orchestrator/taskMoves.ts, src/core/orchestrator/modelReroutes.ts, src/core/claude/claudeSessionOptions.ts, docs/helper/fork_usage-lanes.md

## Checked against upstream

Upstream's `override_model_id` names a model for the start; a later move, a run-out carry-on and Claude Code's fallback may still change it, and it passes over the model's own Use when rule.

## For the merge

Keep. Carry any upstream change to `TaskMoves`, `modelReroutes`, `CrewStarts` or the Claude session options into the hooks named here.
