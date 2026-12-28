# First mate tool fixes: card-less answer and flat review_of

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `3c37618e4` `84d8c77e3` `be0a1f9e6`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A card-less answer is told to omit answers_message and a string id is refused clearly; a flat review_of starts its review on every first mate seat.

## Why

The first mate hit schema errors and a review that did not start.

## Where it lives

src/core/pi/cardTool.ts, src/core/pi/crewTools.ts, src/core/session/tools.ts, src/core/orchestrator/captainWakes.ts

## Checked against upstream

Upstream's cardTool.ts shares 1 of 10 added lines and still types answers_message as an integer only; crewTools.ts shares 2 of 21. Upstream's 4ca7505c0 and b162f1a86 change review stops, a different rule.

## For the merge

Keep.
