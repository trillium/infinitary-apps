# A conversation that never took a turn reopens under its own id

- Status: kept (compared with upstream main a66274774b)
- Commits: `a5a06e47d` `9073d1f78`
- Upstream change: none
- Lifetime: temporary
- Remove when: Keep until upstream fixes issue 2691, then drop the two files and their calls, the `also` words and field, and the saved-data section.
- Forwarded: reported as upstream issue 2691
- Present in the tree: `src/core/claude/neverTurned.ts` `src/core/orchestrator/foldRestarts.ts`

## What

A Claude conversation with no transcript, no app copy and no served prompt reopens under the same id, with no note and no restart message. Restart messages waiting on one task become one before a turn reads them: one copy of the brief, the transcript of the newest earlier conversation that took a turn, and a repair's rules, a move's left-behind work or a crash's warning when one of them held them.

## Why

Each reopen of a parked task made another empty conversation and queued the whole brief again; one turn read 16 copies. This is an app change for every user.

## Where it lives

src/core/claude/neverTurned.ts and src/core/orchestrator/foldRestarts.ts (the fork's own), with calls from src/core/claude/session.ts, src/core/orchestrator/crewSessions.ts and src/core/orchestrator/crewFacts.ts, the `also` words in src/core/orchestrator/crewSession.ts, the `also` field in src/core/orchestrator/turnWakes.ts, docs/claude-client.md and docs/saved-data-compatibility.md.

## Checked against upstream

Upstream main a66274774b still opens a new id for a never-used conversation and hands every waiting restart message to one turn; reported as infinitary-labs/infinitary-apps issue 2691.

## For the merge

Keep until upstream fixes issue 2691, then drop the two files and their calls, the `also` words and field, and the saved-data section. Upstream main also restores a swept transcript from the app's copy for coding sessions, in the same lines of `openRolling`; keep the `neverTurned` case after that restore.
