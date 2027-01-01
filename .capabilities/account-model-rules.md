# Models tied to Claude accounts, as hard limits

- Status: kept (compared with upstream v0.8.23 6808758448)
- Commits: `5da292bf5` `231dc77c1`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships a per-account list of allowed models and a way to keep a model to named accounts that no launch passes
- Forwarded: no
- Present in the tree: `src/core/routing/fork_ruledAccountSelector.ts` `src/core/routing/fork_accountModelLimits.ts` `src/core/routing/fork_accountModelRules.ts` `src/shared/fork_accountModels.ts` `docs/fork_account-models.md`

## What

Two rules kept at the home by account key: the models one Claude account may run, and the accounts one model is kept to. Both are hard limits that routing, a named model, a task's own account, a move, an admin force, Automatic placement, the small helper calls (a decision question, a program's question, a web search) and the first mate's seat obey, on this computer and on every computer that runs work. The first mate and an admin program set them through the actions `allowed-models`, `model-only-on` and `model-account-rules`; Settings, Intelligence shows the feature's switch, on by default, with a line for each Claude account a rule touches.

## Why

The captain asked to tie model selection to accounts: a model or a set of models to one account, and a model available on one account only. Their first use is one account that runs Fable and nothing else, with Fable on no other account.

## Where it lives

src/shared/fork_accountModels.ts, src/shared/fork_accountModelsActions.ts, src/shared/fork_intelligenceActions.ts, src/shared/fork_panelTables.ts, src/shared/channels/fork_accountModels.ts, src/shared/channels/fork_signInChannels.ts, src/core/routing/fork_accountModelLimits.ts, src/core/routing/fork_accountModelRules.ts, src/core/routing/fork_ruledAccountSelector.ts, src/core/routing/fork_pickedModel.ts, src/core/routing/fork_homeRouting.ts, src/core/computers/fork_accountChoice.ts, src/core/orchestrator/fork_accountModelGates.ts, src/core/orchestrator/fork_ruledFlagship.ts, src/core/dispatcher/fork_accountModelHandlers.ts, src/renderer/src/settings/fork_AccountModelRules.tsx, src/renderer/src/settings/fork_IntelligenceRows.tsx, docs/fork_account-models.md. Hooks in upstream files, a call or two each and none past the hook budget: src/core/computers/accountChoice.ts (`selectorUnderAccountModels`, `taskRuleCheck`, `accountAsks`), src/core/routing/homeRouting.ts (`forkRouting`), src/core/placed/homePlacedSessions.ts (`signInsUnderAccountModels`), src/core/orchestrator/starts.ts (`startLimit`), accountSwitch.ts (`switchLimit`), useOnHold.ts (`ruleHoldWait`), src/core/services.ts (`seatRules`), homeSeat.ts (`seatUnderRules`), firstmateSeat.ts (`pickedSeatAccount`, `seatAccountFor`, `seatRefusal`), firstmateModelPick.ts (`seatRuns`), crewWebSearch.ts (`searchChoiceThere`), homeCrewTools.ts (`accountsForSearch`), src/core/session/questionTurns.ts (`accountForModel`), src/core/search/webSearchRows.ts (`bindingForSearch`), src/core/placed/automaticPlacement.ts (`servedUnderAccountModels`), crewSupervisorOptions.ts (`TaskRuleCheck`), src/shared/actions.ts, src/shared/channels/signIns.ts, src/shared/panelChanges.ts, src/shared/panelSettings.ts and src/renderer/src/settings/SubscriptionsTab.tsx (one spread or one row each).

## Checked against upstream

Upstream has Use on (projects), Use when (conditions) and Prefer for an account, and a model's own Use when; none says which models an account may run or which accounts a model may run on, and a preference or an admin force passes each of them.

## For the merge

Keep. Every computer's account selector is made by `selectorUnderAccountModels`, so a new path that chooses an account for a model through `AccountSelector` obeys the rules with no new hook; a path that names its account itself asks `AccountAttachment.rulesAllowTask` (`TaskRuleCheck`). A path that chooses its model first and then asks for an account without naming it (`selectForSpawn(taskId, provider)`) wraps that pick in `pickingFor(model, ...)`; unwrapped, the pick is read as a model no rule names and takes no account kept to a list. From v0.8.24 a move home names its model in the pick itself (`computerMoves.ts`), so it needs no wrap. The first mate's seat is `RuledFlagship`, a subclass, so upstream's `flagship.ts` carries no line of this; if upstream changes what `isEligible`, `servesFirstmate` or `deriveForProvider` mean, read `fork_ruledFlagship.ts` again. If upstream changes how `AccountSelector` reads Use on (`allows`), an account's list (`accountModels`) or the accounts a pick passes over (`passing`), read `fork_ruledAccountSelector.ts` again: its bounded test fails when one of those stops holding the limit.
