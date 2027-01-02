# A panel reads each Claude account's rules

- Status: kept (compared with upstream release v0.8.24 4bba6f4b7)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/shared/fork_accountRules.ts` `src/shared/personal/fork_accountRulesContracts.ts` `src/core/routing/fork_panelAccountRules.ts` `src/shared/contract-changes/panel-account-rules.md`

## What

The panel read `claude.rules`, declared in a panel's manifest as `quota.snapshot` is, answers for each Claude account its name as `quota.snapshot` gives it, its Use when rule, while Account model rules is on its model rules (Runs only, The only account that runs, One of the accounts that run, Never runs), and the computer its sign-in is on, as Settings shows it.
It is read again when a rule or the switch changes, and it never carries a login email, an account id or key, or a token.
This read changes nothing and no panel changes a model rule; Use when keeps its own separately granted action.

## Why

The captain's Inference use panel shows each account's rules beside its allowance, and a panel could not read them: the docs said so on purpose, with no choice of the captain's behind it.

## For the merge

The fork's lines in upstream's files are the read's one spread in `src/shared/reads.ts` (its entry is in `src/shared/fork_reads.ts`), its name in `panelReadNames.ts`, `contracts.ts` (name, type and export) and `vocabulary.ts`, one spread in `src/core/dispatcher.ts` that sends the push after a Use when save (the wrapper is in `src/core/dispatcher/fork_accountModelHandlers.ts`), and the channel beside the account model rules' own (`src/shared/channels/fork_accountModels.ts`).
The projection is `src/core/routing/fork_panelAccountRules.ts`; the answer is built at the home, so a window and a phone add no code.

## Where it lives

`src/shared/fork_accountRules.ts`, `src/shared/personal/fork_accountRulesContracts.ts`, `src/core/routing/fork_panelAccountRules.ts`, `src/core/dispatcher/fork_accountModelHandlers.ts`, `src/shared/fork_reads.ts`, `docs/fork_account-models.md`, `docs/personal-panels.md`.
