# Ambient music journey reads presence from events, not the Mac's state

- Status: kept (compared with upstream main 7c2e9e285 only for the presence module; the ambient music feature itself was not compared)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `src/main/presence.ts` `src/main/presence.test.ts` `tests/e2e/ambient-music.spec.ts` `docs/ambient-music.md` `release-notes/changes/ambient-music-events-presence.json`

## What

The presence setting `INFINITARY_PRESENCE` gains a mode `events`. It keeps the lock and unlock events but reads no state at start (no console lock read, no screen or session subscription). The ambient music journey at `tests/e2e/ambient-music.spec.ts` launches with `events`, so it passes on a locked Mac screen, where the `system` mode reads the screen as locked and reports away at start.

## Why

On a locked screen the journey failed on untouched main with `Expected "playing", Received "away"`, because the presence reading at start came from the locked session. A journey that needs a fixed presence should not depend on the real one.

## Where it lives

src/main/presence.ts (the `events` mode), src/main/presence.test.ts, tests/e2e/ambient-music.spec.ts, docs/ambient-music.md, docs/renderer.md and docs/card-authoring.md (the setting's two modes).

## Checked against upstream

Only the presence module was compared with upstream main 7c2e9e285, which has no `events` mode.

## For the merge

Keep. Keep the `events` mode in `src/main/presence.ts` when upstream's presence code changes.
