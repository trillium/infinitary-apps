# The journey chooser reads the channels, reads and window methods the fork keeps in files of its own

- Status: kept (compared with upstream release v0.8.25 5a1e12f1d)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: the fork keeps no channel, read or window method in a file of its own, or upstream's chooser follows every spread
- Forwarded: no
- Present in the tree: `scripts/fork_spread-tables.ts` `tests/fork_spread-tables.test.ts` `release-notes/changes/fork_journey-chooser-spread-tables.json`

## What

Rule 7 of the journey chooser (`docs/testing.md`, "Journeys on the pull request") picks a journey that calls a `window.infinitary` method, or names a read, whose message a change edits.
It now sees such a change wherever the fork writes it:

- a read in a table the read catalog spreads in, such as `...forkReads` in `src/shared/reads.ts`;
- a channel in a table one of the contract's groups spreads in, however deep, such as `...forkSettingsChannels` in `src/shared/channels/settings.ts`;
- a method of `forkApi` in `src/preload/fork_api.ts`, which `createApi` spreads in.

Each table is compared entry by entry on both sides of the change, as the contract's own are.
A table built by a call, or imported other than by a relative path, is not followed.

## Why

The fork keeps its additions in `fork_` files with one line in upstream's, and the chooser read only upstream's files: a change inside `forkReads` picked no journey, and neither did one to any of 86 window methods the fork adds, some of which 13 journeys call.

## Where it lives

scripts/fork_spread-tables.ts (`addSpreadTables`), scripts/window-messages.ts (its call, the loop over the catalog's tables, and `fork_api.ts` with `forkApi` beside upstream's preload modules), tests/fork_spread-tables.test.ts, tests/window-messages.test.ts (`fork_api.ts` beside upstream's preload modules), scripts/check-quick.ts and tests/check-quick.test.ts (the new script among those whose edit runs the journey lint, which loads it)

## Checked against upstream

Upstream v0.8.25 follows the contract's own spreads one module deep and no spread in the read catalog. Its catalog spreads in no table, and its contract's groups spread in none, so nothing of its own is missed and there is nothing to report.

## For the merge

Keep the nine fork lines in scripts/window-messages.ts. If upstream moves the read catalog, `createApi` or `contractObjects`, point the call at the new place; tests/window-messages.test.ts fails when a method of `fork_api.ts` is no longer seen.
