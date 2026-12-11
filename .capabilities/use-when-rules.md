# Use when rules in the one account pick

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `33414a9e6`, `0ca4534e8`, `f1fe9800e`
- Upstream change: none

## What

Every connected account keeps a Use when rule (By the rules with conditions, or Only when I say), read by the one account pick right after Use on, with an end on Prefer for crew work.

## Why

The captain decides when each subscription may serve: hours, share left, agents at once, who is at the computers, and crew work or first mate only; Settings draws each rule as a Use when line under every account row, with its editor, tag and Prefer for an hour, and the phone shows it read only.

## Where it lives

src/shared/accountUseWhen.ts, src/core/routing (accountRouter.ts, accountPolicy.ts, accountUseWhenSource.ts), src/core/orchestrator (useOnHold.ts, modelReroutes.ts), docs/use-when.md, and its Settings part: src/renderer/src/accounts (UseWhenPanel.tsx, useWhenWords.ts), src/renderer/src/settings (AccountRow.tsx, AccountGroup.tsx, phonePages.ts)

## Checked against upstream

No upstream file or commit mentions Use when rules.

## For the merge

Keep.
