# The ACP client, tool server and readings shared outside Antigravity

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `660edac1e` `704d34527`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

The Agent Client Protocol client (`acpConnection.ts`), the loopback MCP tool server (`acpToolServer.ts`) and the readings of what the protocol carries (`acpReading.ts`) live in src/core/acp/ and name no program, so a second program that speaks the protocol can share them. Antigravity hands in its own words for a stopped program (`ANTIGRAVITY_ACP_WORDS`, src/core/antigravity/acpWords.ts) and how each tool is listed (`agyServedTool`), and its Gemini-only model choice moves to src/core/antigravity/antigravityModelChoice.ts, called by its session. Behavior does not change, and Antigravity stays off.

## Why

A second program that speaks the protocol, such as OpenCode for crew work, needs the same client and tool server; before this, the protocol code sat in the Antigravity folder and spoke Antigravity's words.

## Where it lives

src/core/acp (acpConnection, acpToolServer, acpReading and the reading tests), src/core/antigravity (acpWords, antigravityModelChoice, antigravitySession, antigravityAuth, antigravitySignInCheck, toolBudget), docs/antigravity-client.md, docs/windows.md

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no src/core/acp/; the three modules are still in src/core/antigravity/. Upstream's commits since the recorded sync point in src/core/antigravity are d2afa9a11, 206d0a6ad, ed3fcc764, 956bd96bd, 88258fb97, 64f3a0a2e, 97bf043f9 and d1488abe3; none moves the protocol code out of the Antigravity folder. Of the three modules, only acpToolServer.ts changes upstream: d2afa9a11 removes its `hold` and `refused`.

## For the merge

Keep. Apply upstream's edits to src/core/antigravity/acpConnection.ts, acpToolServer.ts and acpReading.ts to their copies in src/core/acp/ (at upstream main 260ee2de9, d2afa9a11's removal of the tool server's hold), and keep Antigravity's own words and model choice in src/core/antigravity/ beside upstream's split of its session (206d0a6ad).
