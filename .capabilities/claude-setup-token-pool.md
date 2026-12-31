# Claude setup tokens and the pool

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `c25447ea1` `f1c4fcf1d` `041dbc569` `a8360ea8e` `e3138f3f6` `3901ab1ca` `3938ac44f` `fb8973805` `43e8308ac` `8b4df9cb0` `1aea94717` `5e1f989e7` `343e42a36` `af6396fa7` `c6f35a0bd` `5cb19b253` `7e6d13be1` `5e02ff2ec` `9320bcaec` `76f341009` `eb819d049` `4286f5977` `596121384` `8acd70582` `70ff9754f` `c3d66289b`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A Claude run can sign in with a setup token. Tokens live as files in a folder on a Mac or a Linux computer (`installedTokenFolder`; Windows and a run from source adopt none), a pool of them runs Claude work, each Claude account runs on its own token file, and the pool's allowance is read from one computer's snapshot or an allowance reader. Settings shows and manages the folder and lets a person choose a token beside Sign in on the once-more card; a command line adds, lists, checks, removes and sends tokens; a row keeps a chosen name and shows the login its token signs in as. The app opens before it reads a new token file, and the file's account appears once the read ends. The client receives every token, whether from an account file, the pool or a run's program, by file descriptor, and a crew shell's environment never holds it. A token-file account lists the models the installed client offers its token, read with that token on the descriptor: a served catalog whole, or the shipped list with the built-in picker's models added, so a Claude model newer than the shipped list still finds the account in the crew pick.

## Why

The captain runs Claude work across several computers on subscription logins and wants one place that holds the logins, with no interactive sign-in on each machine and no step in the app. Upstream's per-account Claude Code login needs an interactive sign-in per account and has no token folder, pool or allowance read from a token.

## Where it lives

src/core/claude (claudeClientStart, which hands the client its token and redacts it from the client's error output; claudeRollingSession, which reads it; claudeSetupToken, claudeTokenFolder, claudeTokenPool, setupTokens, fork_tokenModelCatalog), src/shared/claudeTokenFolder.ts, src/core/quota (claudeQuotaSource, quotaSource), src/core/pi/setupTokenAccounts.ts, src/core/accounts/readsTokenFiles.ts, src/renderer/src/settings/ClaudeTokenFolderSection.tsx and accountRows.ts (a setup token's sub line joins with upstream's `FACT_GAP`), the setup-token scripts in scripts/, scripts/claude-token.ts, docs/agent-authentication.md

## Checked against upstream

No upstream file or commit mentions a setup-token folder or pool: git grep over src, scripts and docs finds only src/core/workspace/projectSetups.ts, which is unrelated. Upstream's Claude commits since the sync point are 045341690 (Claude crews under a Claude Code policy), 2481e9c4c (local allowance reset times), 33f502d85 and f931a8f2d; none replaces the token pool. The fork's squashed catch-up a80307f93 already carries 045341690 and 2481e9c4c (their added lines are present in the fork's files), and the pool is already wired onto the reworked quota files.

Note: c25447ea1 also added src/core/pi/accountCutOffRecord.ts. Upstream's src/core/pi/accountRecord.ts replaced it, and it left the tree at merge 93e2fdf2a; the file is gone and nothing of it is kept.

## For the merge

Keep. Nothing to re-wire for 2481e9c4c, already in the fork; re-wire the token source only if a later upstream merge changes the quota files again, as 343e42a36 did once before. Through a conflict in src/core/models/clientLists.ts or src/core/models/accountStore.ts, keep the `tokenFile` option `claudeListReader` takes and the store passes (`tokenFileListRead`), its built-in-picker branch (`tokenFilePickerModels`), and the `spawn` and `env` that `readClaudeModelCatalog` passes on to the idle query.
