# Make a setup token on any computer with a pasted code

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `cc3557aef` `923619641`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

Each computer that runs work and adopts token files shows Add a token under its group in Settings, Intelligence (`DeviceTokenAdd`). The step runs the guided mint on that computer as a sign-in (`SignInHost.mint` over `TokenMints`): its link goes home as a notice, a person opens it on any device, signs in to Claude and pastes the code back, and the token is written as `<name>.token`, mode 600, in that computer's token folder and nowhere else, never logged. It is not sent unless the app tries it for an account on another computer (`try-saved-setup-token.md`). On the card asking a Claude account to sign in once more, the pool's Use a setup token choice now names the computer that already holds a token for the same login (`tokenElsewhere`), or, when none does, starts the token step on a computer that can make one (the `mint-setup-token` host operation). A token step that ends with no token brings the card back. A computer or view from before the change gets no Add a token and no such button (`canAddToken`, `readsSetupTokenMint`; contract change `setup-token-mint-on-work`).

## Why

Before this, only the home's own token section in Settings and the mint script made a token, each on the computer it ran on, so another computer's Claude login needed a token sent from a computer that had one, or a person at that computer.

## Where it lives

src/core/helper/signIns.ts, src/core/devices/deviceSignIns.ts, src/core/claude/claudeTokenMint.ts, src/core/accounts (claudeAccountCards, claudeAccountCardsHost, homeAccountCards, homeClaudeCards), src/core/orchestrator/hostOps.ts and hostCards.ts, src/core/connection/taskAllow.ts, src/shared/signIns.ts, src/shared/mintProblemWords.ts, src/renderer/src/settings/DeviceTokenAdd.tsx and DeviceSignIns.tsx, src/shared/contract-changes/setup-token-mint-on-work.md, docs/claude-client.md ("A token made on any computer"), docs/helper.md, and tests/e2e/device-sign-ins.spec.ts

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no `canAddToken`, `DeviceTokenAdd`, `mint-setup-token` or setup-token folder of any kind (see the pool's entry, claude-setup-token-pool.md). Upstream's commits since the recorded sync point in the same sign-in and account files (b96c1fbe6, ed3fcc764, f8fce508d) hold a refused account, move Antigravity to its own sign-in and read every computer's accounts; none makes a token.

## For the merge

Keep, with the pool's entry and the mint script's (claude-setup-token-mint.md) it builds on. Through a conflict in src/core/helper/signIns.ts or src/core/devices/deviceSignIns.ts, keep upstream's provider sign-ins and the `setupToken` branch beside them.
