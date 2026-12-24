# The first mate reloads a short index after a condense

- Status: kept (compared with upstream v0.8.20 205dcebba)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `src/core/orchestrator/foldIndex.ts` `src/shared/shortReload.ts` `src/shared/shortReloadActions.ts` `src/renderer/src/settings/ShortReloadRow.tsx` `src/core/orchestrator/foldIndex.test.ts`

## What

After a condense, and in a new conversation, the first mate's complete context carries an index of the crew, open cards and open messages instead of every row. Repositories, project scopes, directions, computers, schedules, tasks assigned to the first mate and quota stay whole. A Settings switch, Short reload after a condense, is on by default and saved only while off.

## Why

On the record of Dec 22 the full state after a condense was 395,250 characters, and 13 condenses followed in 32 minutes (FORK-1158).

## Where it lives

src/core/orchestrator/foldIndex.ts, src/core/orchestrator/firstmateContext.ts (one call in `forTurn`), src/shared/shortReload.ts, src/shared/shortReloadActions.ts (the catalog line), src/renderer/src/settings/ShortReloadRow.tsx, docs/orchestrator-contract.md

## Checked against upstream

Upstream's `FirstmateContext.forTurn` sends every section whole in a complete context and has no index or switch.

## For the merge

Keep. Fork lines in upstream files, all small hooks to keep: firstmateContext.ts (one import and one expression in `forTurn`), dispatcher.ts and settingsStore.ts (the switch's get and set), channels/settings.ts (its two channels), preload/api.ts and windowApi.ts, settingsPlaces.ts and GeneralTab.tsx (the row), actions.ts (one import and one spread of `shortReloadLines`), panelChanges.ts, panelChangePlace.ts, panelSettings.ts and personal/contracts.ts (the panel grant, place and type name). Keep the rest in foldIndex.ts and shortReloadActions.ts.
