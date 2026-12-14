# Use when rules in the one account pick

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `0b50cddef` `42e5102b0` `7af3f0527` `33ee72aa2` `263613ee9` `8db3fcae9` `cc1a1cf61` `fdd9c1d8a`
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
The Recommendation tool's Save, disabled while nothing changed, sits on the same Intelligence tab as a new account's name editor, so upstream's claude-access journey presses the Save inside the new account's rename form, the form with the Account name field (`8db3fcae9`, taken by the merge in place of `33ee72aa2`'s search inside the account row).
An Automatic task that no computer takes only because Use when or Use on holds its models says that wait, with when the rules next allow it (`cc1a1cf61`: `limitsThere` in src/core/computers/accountChoice.ts, `AutomaticWait.limited` in src/core/placed/automaticPlacement.ts, docs/helper.md, "Automatic starts"). Bringing it onto v0.8.18 keeps `limitsThere` beside upstream's `heldBySignIn`, and its test (src/core/placed/automaticPlacement.limits.test.ts) reads each computer's accounts through upstream's account facts and `AccountSelectors`. Fork main's `fdd9c1d8a` named the crew-actions wait first when the approval mode held an Automatic task; v0.8.18 has no approval mode in routing, so the merge reverses it whole, its release note and pictures included.
