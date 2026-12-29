# A Claude client file that cannot run reads as an unusable client

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `459b213b8` `f5f4bf8fd`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/claude/claudeCli.ts` `src/shared/claudeClient.ts` `docs/claude-client.md`

## What

`checkClaudeClient` reads `claude --version` and, when the system refuses to start the file (a text placeholder an interrupted update left, a program for another processor), returns an `unrunnable` state naming the file. The account is stamped `client_missing` with the sentence "Claude Code at {path} can't run, so it can't be used. Reinstall Claude Code." Before, the raw `spawn ENOEXEC` showed when a task started.

## Why

A Claude Code update left a text placeholder where the program belongs and every Claude start on one Mac failed with the raw error. This is an app change for every user.

## Where it lives

src/core/claude/claudeCli.ts, src/shared/claudeClient.ts, the message `accountsClaudeClientUnrunnable` (English only), docs/claude-client.md, docs-site troubleshooting ("Claude Code will not run", English only).

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no unrunnable state in `checkClaudeClient`.

## For the merge

Keep. Upstream has no equivalent.
