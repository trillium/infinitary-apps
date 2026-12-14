# Use when rules in the one account pick

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `0b50cddef` `42e5102b0` `7af3f0527` `33ee72aa2` `263613ee9`
- Upstream change: none

## What

Every connected account keeps a Use when rule (By the rules with conditions, or Only when I say), read by the one account pick right after Use on, with an end on Prefer for crew work; a Recommendation tool the pick asks first can add the condition Only when my tool recommends it and put its first allowed account over the usual ranking.

## Why

The captain decides when each subscription may serve: hours, share left, agents at once, who is at the computers, and crew work or first mate only; the person's own Recommendation tool (none, an address or a command) ranks a provider's accounts before the pick; Settings draws each rule as a Use when line under every account row, with its editor, tag and Prefer for an hour, and the phone shows it read only.

## Where it lives

src/shared/accountUseWhen.ts, src/core/routing (accountRouter.ts, accountPolicy.ts, accountUseWhenSource.ts), src/core/orchestrator (useOnHold.ts, modelReroutes.ts), docs/use-when.md, the tool (src/shared/recommendationTool.ts, src/core/routing/recommendationTool.ts) and its Settings part: src/renderer/src/accounts (UseWhenPanel.tsx, useWhenWords.ts), src/renderer/src/settings (AccountRow.tsx, AccountGroup.tsx, RecommendationToolRow.tsx, phonePages.ts)

## Checked against upstream

No upstream file or commit mentions Use when rules.
Upstream main e1938093d has no Recommendation tool either: none of its files (src/shared/recommendationTool.ts, src/core/routing/recommendationTool.ts, RecommendationToolRow.tsx) and no commit or text naming such a tool or the condition Only when my tool recommends it.

## For the merge

Keep. v0.8.18 builds the home's account selector inside `AccountSelectors` from `ownAccountFacts`, so the merge passes the Use when source to `AccountSelectors`, which hands it to every computer's selector, the home's included, and keeps `servesRules` and `ruleWaitUntil` on the router. It also took crew approval out of routing, so `approvalOnly` is gone beside the fork's `useWhenOnly`. The Prefer for an hour menu item stays hidden where upstream hides Prefer for a provider with one account.
The Recommendation tool's Save, disabled while nothing changed, sits on the same Intelligence tab as a new account's name editor, so upstream's claude-access journey looks for the new account's Save inside its account row (`33ee72aa2`).
