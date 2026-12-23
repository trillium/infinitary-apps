# The app counts its own GitHub calls and staggers reads after a reset

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

The app writes GitHub's used count beside its own calls by caller to `forges/github-calls.log`.
After a spent allowance, each check, run and main-branch watch reads again at its own point in the five minutes past the reset.

## Why

One hourly allowance is shared by every program signed in as the same person, and nothing said which of them spent it.
Watches that all read at the reset spent hundreds of calls in one step.

## Where it lives

src/core/forge/githubCalls.ts, src/core/forge/signInStore.ts, src/core/forge/homeForges.ts, src/core/orchestrator/githubCallers.ts, src/core/orchestrator/allowanceSpread.ts, src/core/orchestrator/checkWatch.ts, src/core/orchestrator/runWatch.ts, src/core/orchestrator/mainCheckWake.ts, docs/forge.md

## Checked against upstream

Upstream keeps no count of the app's GitHub calls and reads every waiting watch at the reset.

## For the merge

Keep. The hooks in upstream's files are one call each; the bulk is in the fork's own files.
