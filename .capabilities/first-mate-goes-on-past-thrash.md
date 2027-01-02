# The first mate goes on past Claude Code's autocompact thrash stop

- Status: kept (compared with upstream main a5f3b9c006 and release v0.8.20)
- Commits: `98abfb2fe` `ae3df3eac` `eea74e2f0` none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A Claude first mate turn that Claude Code ends with its autocompact thrash stop ("Autocompact is thrashing", terminal reason `rapid_refill_breaker`) or its blocking limit (`blocking_limit`) now reads as the context limit, so the first mate opens a fresh conversation with its recent-turn digest instead of raising its problem card with Retry.
The first mate's context-limit line on the feed, and beside the captain's message after a second overflow or with Hold messages during a condense off, says the app tries again on its own instead of asking to try again, and reads a limit the session typed even when the provider's words name none.
After a summary, an input built while the summary's complete context is still unread carries only what changed since it, so one request no longer holds two complete copies; once the session refuses an input that rests on that context, or the turn, a turn Claude Code ran on its own included, ends with it unread, the next input is complete again.

## Why

The captain's first mate stopped with "the conversation grew too long for the model - try again" after Claude Code summarized three times in a row: the app typed only `prompt_too_long` as the context limit, and the second complete context pushed a request past the summary point.

## Where it lives

src/core/claude/claudeEvents.ts (the reasons), src/shared/plainProblem.ts and src/shared/feed.ts (the line), src/core/orchestrator/contextDelivery.ts with three lines in firstmateAgent.ts, one in firstmateSessionEvents.ts and one field in firstmateTurn.ts (the single complete context), docs/claude-client.md, docs/firstmate-runaway-hardening.md, docs/orchestrator-contract.md, tests/e2e/scenarios/contextThrash.ts

## Checked against upstream

Upstream main a5f3b9c006 types only `prompt_too_long` as the context limit and keeps "try again" on the first mate's line.

## For the merge

Keep. If upstream types more of Claude Code's terminal reasons, keep the larger set; if upstream reshapes `ContextDelivery`, keep the rule that one complete context goes out per reset while its turn runs, and that a refused input or a turn's end drops it as a base.
