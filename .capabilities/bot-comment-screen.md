# Screen bot comments with the decision model

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `cf342863b` `920af0e68` `0fb7129fa`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/decisions/botCommentScreen.ts` `src/core/decisions/botCommentScreen.test.ts` `src/core/orchestrator/pullComments.ts` `src/core/forge/providers/github/comments.ts` `release-notes/changes/bot-comment-screen.json`

## What

A decision use, `bot-comments` (Screen bot comments, on by default), asks one question per bot comment before a pull request comment wake: `work`, `nothing` or `unclear`. Only an answered `nothing` leaves a comment out of the wake; the cursor still counts it as read. Any other answer, a failed call, a use that is off or unreadable words wake the crewmate as before. Check news arrives through its own wake.

## Why

A replay of one week's 379 bot comment wakes hid none of the comments that needed work and would have spared 248 crewmate wakes, about $27.6 a week at list prices.

## Where it lives

src/core/decisions/botCommentScreen.ts, src/core/orchestrator/pullComments.ts (`withoutQuietBots`), src/core/orchestrator/changeContext.ts (`screenBotComments`), src/core/orchestrator/homeChangeDelivery.ts, src/core/services.ts, src/core/forge/forge.ts (`words`), src/core/forge/providers/github/comments.ts, src/shared/decisionUses.ts, src/shared/decisionAnswerWords.ts, src/renderer/src/settings/DecisionsGroup.tsx, docs/decision-models.md, docs/forge.md.

## Checked against upstream

Upstream v0.8.20 has no bot comment screen; its `DECISION_USES` ends at `event-screen`, `card-reader`, `saved-reset`, `tags`, `inside-job`, `merge` and `action-review`.

## For the merge

Keep. Add `bot-comments` beside `event-screen` in `DECISION_USES`, `DECISION_USE_IDS`, `USE_ANSWERS` and `USE_WORDS`; its five messages are English only (`.capabilities/english-only/messages.txt`).

0fb7129fa gives this use, Cards that no longer apply (stale-card-check.md) and Daily note digest (morning-note-digest.md) their own short line in Settings (`settingsDecisionUse…Does`), which upstream v0.8.23's decision use rows draw beside the whole sentence.
