# A refused Claude login clears after a sign-in (superseded earlier)

- Status: superseded (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `ff38d322e` `3f5e450a1` `63c83120a` `b5aa1f524` `292767147`
- Upstream change: `63df9b21d` `2586070cc` `bf36e392b`
- Lifetime: temporary
- Remove when: already replaced upstream; delete this entry at the next merge
- Forwarded: no
- Absent from the tree: `scripts/prove-refused-clears.ts` `scripts/refused-clears.ts` `scripts/canary-claude-shape.ts` `src/core/claude/claudeRefusalRecovery.integration.test.ts` `tests/canary-claude-shape.test.ts` `tests/prove-refused-clears.integration.test.ts` `prove:refused-clears` `.pr-evidence/task-infinitary-claude-fix`

## What

A refusal recorded before a sign-in no longer outlived it; a command proved a refused login clears and an opt-in canary checked the launch shape. The fork later took upstream's refusal handling and its flagship refusal test, and these scripts and tests are gone from the tree.

## Why

A refused sign-in kept blocking an account after the person had signed in again.

## Where it lives

Already out of the tree: scripts/prove-refused-clears.ts, scripts/refused-clears.ts, scripts/canary-claude-shape.ts and claudeRefusalRecovery.integration.test.ts do not exist at the fork's main or at upstream.

## Checked against upstream

The fork's merge 93e2fdf2a says it took upstream's refusal handling. Upstream's own handling is in 63df9b21d (stop re-sending a rejected Claude sign-in) and 2586070cc (name a credits refusal as credits).

The upstream merge also removed the leftovers that still sat at the fork's main: the `prove:refused-clears` script in package.json, and docs/claude-client.md's sections "The launch-shape canary" and "Proving a refusal clears", which described scripts and tests that no longer exist, and the `.pr-evidence/task-infinitary-claude-fix` folder with its proof picture.

## For the merge

Nothing left to drop. If a refusal outlives a sign-in again after the upstream merge, the cause is upstream's code, not a fork patch.
