# Claude setup tokens and the pool

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `c25447ea1` `f1c4fcf1d` `041dbc569` `a8360ea8e` `e3138f3f6` `3901ab1ca` `3938ac44f` `fb8973805` `43e8308ac` `8b4df9cb0` `1aea94717` `5e1f989e7` `343e42a36` `af6396fa7` `c6f35a0bd` `5cb19b253` `7e6d13be1` `5e02ff2ec` `9320bcaec` `76f341009`
- Upstream change: none

## What

A Claude run can sign in with a setup token. Tokens live as files in a folder on a Mac, a pool of them runs Claude work, each Claude account runs on its own token file, and the pool's allowance is read from one computer's snapshot or an allowance reader. Settings shows and manages the folder and lets a person choose a token beside Sign in on the once-more card; a command line adds, lists, checks, removes and sends tokens; a row keeps a chosen name and shows the login its token signs in as.

## Why

The captain runs Claude work across several computers on subscription logins and wants one place that holds the logins, with no interactive sign-in on each machine and no step in the app. Upstream's per-account Claude Code login needs an interactive sign-in per account and has no token folder, pool or allowance read from a token.

## Where it lives

src/core/claude (claudeSetupToken, claudeTokenFolder, claudeTokenPool, claudeAccounts, setupTokens), src/core/quota (claudeQuotaSource, quotaSource), src/core/pi/setupTokenAccounts.ts, src/renderer/src/settings (ClaudeTokenFolderSection, ClaudeAccountsSection), scripts/setup-token-*.ts, scripts/claude-token.ts, docs/agent-authentication.md, docs/claude-accounts.md

## Checked against upstream

No upstream file or commit mentions a setup-token folder or pool: git grep over src, scripts and docs finds only src/core/workspace/projectSetups.ts, which is unrelated. Upstream's Claude commits since the sync point are 045341690 (Claude crews under a Claude Code policy), 2481e9c4c (local allowance reset times), 33f502d85 and f931a8f2d; none replaces the token pool, and 2481e9c4c touches the quota code the pool wraps, so the merge must keep the pool's source wired in.

## For the merge

Keep. At the merge, take upstream's quota rework and re-wire the token source onto it, as 343e42a36 did once before.
