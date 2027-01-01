# Use when rules in the one account pick

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `0b50cddef` `42e5102b0` `7af3f0527` `8db3fcae9` `980b64047` `782698b59` `825ccbdb1`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

Every connected account keeps a Use when rule (By the rules with conditions, or Only when I say), read by the one account pick right after Use on, with an end on Prefer for crew work; a reopened task whose accounts are each skipped by a rule or out of allowance waits once, saying both, and opens nothing until one may serve; a Recommendation tool the pick asks first can add the condition Only when my tool recommends it and put its first allowed account over the usual ranking.

A model keeps its own Use when rule too, on its panel in Settings, Intelligence, Models: hours and days, at most N agents at once across all its accounts, and nobody here. Routing passes over a model whose rule does not hold at every start, review and move, as it passes over a held model; a model a task names or Settings pins still runs; with none left the task waits and says until when; a task already running on a model moves at its next turn once its hours or nobody here stop holding; Why this model, on the model and on a task, names the rule.

## Why

The captain decides when each subscription may serve: hours, share left, agents at once, who is at the computers, and crew work or first mate only; the person's own Recommendation tool (none, an address or a command) ranks a provider's accounts before the pick; Settings draws each rule as a Use when line under every account row, with its editor, tag and Prefer for an hour, and the phone shows it read only.

## Where it lives

src/shared/agentCap.ts, src/shared/accountUseWhen.ts, src/core/routing (accountRouter.ts, accountPolicy.ts, accountUseWhenSource.ts, modelRules.ts, router.ts), src/shared/modelUseWhen.ts, src/core/orchestrator (useOnHold.ts, modelReroutes.ts), docs/use-when.md, the tool (src/shared/recommendationTool.ts, src/core/routing/recommendationTool.ts) and its Settings part: src/renderer/src/accounts (UseWhenPanel.tsx, useWhenWords.ts), src/renderer/src/settings (AccountRow.tsx, AccountGroup.tsx, RecommendationToolRow.tsx, phonePages.ts, ModelUseWhen.tsx, ModelLevels.tsx)

## Checked against upstream

No upstream file or commit mentions Use when rules.
Upstream main e1938093d has no Recommendation tool either: none of its files (src/shared/recommendationTool.ts, src/core/routing/recommendationTool.ts, RecommendationToolRow.tsx) and no commit or text naming such a tool or the condition Only when my tool recommends it.

## For the merge

Keep.
