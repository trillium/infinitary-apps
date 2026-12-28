# Mint a setup token from a script an agent can run

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `98390c573` `915949d7b` `5e7fe78e4` `79c357a4d` `d5838e8db` `f78727ef8`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A script an agent can run mints a Claude setup token for the pool: it waits for the whole token, passes the client path by environment, and proves the behavior with a transcript.

## Why

A person otherwise had to run Claude's setup-token flow by hand on each computer to fill the pool.

## Where it lives

scripts/setup-token-mint.ts, scripts/mint-setup-token.ts, src/core/claude/claudeTokenMint.ts, docs/agent-authentication.md

## Checked against upstream

No upstream file or commit mints a setup token (git grep for 'claude setup-token' over upstream main finds nothing).

## For the merge

Keep.
