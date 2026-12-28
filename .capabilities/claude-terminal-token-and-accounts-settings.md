# Terminal token and a Claude accounts list in Settings (reverted)

- Status: superseded (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `b47d65f96` `5d71c2dc3` `82357f31f` `3c7f748cc` `fdc8bd29b` `a47b08bfe` `d03828583` `cce72044d` `0af9dc691` `ee8d39e2d`
- Upstream change: `2198f4f73` `b8266b83c` `66bb79797` `27ae84bbc`
- Lifetime: temporary
- Remove when: already replaced upstream; delete this entry at the next merge
- Forwarded: no
- Absent from the tree: `src/renderer/src/settings/ClaudeAccountsSection.tsx` `docs/claude-accounts.md` `.pr-evidence/task-infinitary-token-keeping`

## What

An early attempt let the Claude client run on the token the person's terminal sets and listed, added and told apart Claude accounts in Settings. All of it was reverted.

## Why

The captain wanted accounts told apart and the terminal's token honored. Upstream then gave every Claude account its own Claude Code login and kept each account on a computer that runs work, which covers the need without ambient credentials.

## Where it lives

Already out of the tree: the reverts removed the code; the fork's merge 93e2fdf2a took upstream's Claude accounts.

## Checked against upstream

Compared the reverted commits' files with upstream main: none of them is present at upstream main. One leftover was still at the fork's main until the upstream merge: the `.pr-evidence/task-infinitary-token-keeping` folder the reverted commit 82357f31f added, which that merge removed. Nothing else is left to drop.

## For the merge

Nothing left to drop; the entry records why the work stopped.
