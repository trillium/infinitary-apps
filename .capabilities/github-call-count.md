# The app counts its own GitHub calls

- Status: kept (upstream main efe71e5cfb and release v0.8.20 205dcebba were searched as text: neither reads GitHub's used count)
- Commits: `7e6737b60` `9b8aafb71`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

The app writes GitHub's used count beside its own calls by caller to `forges/github-calls.log`.

## Why

One hourly allowance is shared by every program signed in as the same person, and nothing said which of them spent it.

## Where it lives

src/core/forge/githubCalls.ts, src/core/forge/signInStore.ts, src/core/forge/homeForges.ts, src/core/forge/index.ts, src/core/forge/signIns.ts, src/core/batches/batches.ts, src/core/orchestrator/githubCallers.ts, src/core/orchestrator/crewSupervisor.ts, scripts/limits.ts, docs/forge.md

## Checked against upstream

Upstream's src/core/forge/callOwners.ts also tallies calls by owner in the same log; the fork's githubCalls.ts is kept beside it.

## For the merge

Keep. The bulk is in the fork's own files.
src/core/forge/signInStore.ts (the log's writer, sharing the health log's append) and src/core/forge/homeForges.ts (the counted fetch's wiring) hold more than a hook, so look there first.
The other changes in upstream's files are a line or two each, besides the docs/forge.md section.
