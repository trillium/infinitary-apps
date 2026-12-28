# Cards that no longer apply end or get a line

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `7a4ef0b89` `c532fc084`
- Upstream change: none; upstream tracks the general gap as issue #1051
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/shared/staleCards.ts` `src/core/orchestrator/staleCardFacts.ts` `src/core/orchestrator/staleCards.ts` `src/core/orchestrator/staleCardWake.ts` `src/core/decisions/staleCardCheck.ts` `src/core/decisions/startStaleCards.ts` `src/core/storage/staleCardAsks.ts` `src/core/prompts/contract-revisions/cards-that-no-longer-apply-wake.md` `scripts/limits-fork.ts` (its STALE_WORDS_LIMIT row) `docs/stale-cards.md` `release-notes/changes/stale-card-check.json`

## What

A decision use, `stale-cards` (Cards that no longer apply, on by default), checks each open crewmate or first mate decision card when a typed fact behind it moves: its task closed, its author showed a newer card, the captain chose or wrote about the same work after its last revision, a task it names closed or started, or 24 hours passed. One bounded question answers `current`, `overtaken` or `unclear`. An answered `overtaken` ends the card in place as an ended card with the line "No longer applies:" and the fact with its time, lifts its gate and wakes its author once; `unclear` puts one line at the top of the body and keeps the buttons.

## Why

The captain replied to cards that looked current but no longer applied: on Dec 22, 16 of 121 open cards.

## Where it lives

src/shared/staleCards.ts, src/core/decisions/staleCardCheck.ts, src/core/decisions/startStaleCards.ts, src/core/orchestrator/staleCardFacts.ts, src/core/orchestrator/staleCards.ts (`CardService.stale`), src/core/orchestrator/staleCardWake.ts, src/core/orchestrator/deliveryWakes.ts, src/core/orchestrator/endedCards.ts (`end`'s app line), src/core/orchestrator/crewSupervisor.ts (`cardNoLongerApplies`), src/core/orchestrator/cardEmit.ts (strips the stale mark at emit), src/core/storage/staleCardAsks.ts, src/core/prompts/contract-revisions/cards-that-no-longer-apply-wake.md, scripts/limits-fork.ts (row `STALE_WORDS_LIMIT`), src/core/services.ts, src/shared/decisionUses.ts, src/shared/decisionAnswerWords.ts, src/renderer/src/settings/DecisionsGroup.tsx, docs/stale-cards.md, docs/decision-models.md.

## Checked against upstream

Upstream v0.8.20 ends a question card when its task closes and keeps the task's notes, shows a seen card its author withdrew as ended, and puts a line on a merge card behind its change. Nothing checks whether another card still applies.

## For the merge

Keep. Add `stale-cards` beside `bot-comments` in `DECISION_USES`, `DECISION_USE_IDS`, `USE_ANSWERS` and `USE_WORDS`; its messages are English only (`.capabilities/english-only/messages.txt`). `EndedCards.end` takes an optional sixth argument, the app's line; `cardEmit.ts` strips the stale mark at emit, an upstream file edit the merge must keep. `DeliveryFacts` and `DELIVERY_WORDS` each gain one `card-no-longer-applies` entry.
