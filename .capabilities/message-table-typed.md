# The table of every message has a written type

- Status: kept (compared with upstream release v0.8.25 and upstream main 876de5239)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: temporary
- Remove when: upstream's message compiler writes the table's type itself
- Forwarded: no
- Present in the tree: `tests/fork_message-table-type.integration.test.ts` `release-notes/changes/fork_message-table-type.json`

## What

The message compiler writes `MESSAGES`, the table of every message by name in `src/shared/i18n/messages.generated.ts`, with an interface beside it, `Messages`, that names each message's own function. Upstream leaves the table's type to be inferred. The names, the functions and the code that runs are the same.

## Why

A project that writes declarations has each inferred type of an export written out, and the checker refuses one past about a million characters (TS7056). The fork's own messages on top of v0.8.25's leave room for about a dozen more, so the next fork change that added words failed `pnpm typecheck` in all three projects, whatever its code. Upstream alone is further below the limit and reaches it later.

## Where it lives

scripts/generate-messages.ts (`compileCatalogs`, three lines at the table), biome.json (one line in the unit-cohort exclusions), tests/fork_message-table-type.integration.test.ts, docs/test-cohorts/fork_message-table-type.md

## Checked against upstream

Upstream main 876de5239 still writes the table as `export const MESSAGES = {`, with no type.

## For the merge

Keep the interface and the table's annotation in `compileCatalogs` while the test fails without them. When upstream types the table itself, take upstream's lines and drop this entry; the test may stay while it passes.
