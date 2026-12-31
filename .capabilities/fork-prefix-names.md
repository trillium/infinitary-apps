# The fork's own files take a fork_ prefix, with a tool that renames them and a check on new ones

- Status: kept (compared with upstream main d21eeb9df and release v0.8.20 205dcebba)
- Commits: `86a429444` `d34316926` `aba9d940f`, none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/fork_rename.ts` `scripts/fork_name_check.ts` `tests/fork_rename.test.ts` `tests/fork_name_check.test.ts` `release-notes/changes/fork-prefix-names.json`

## What

Every file the fork adds is named with a `fork_` prefix (`fork_gadgetTools.ts`), so the fork's own files are plain at a glance and never collide with a file upstream later adds under the same name. A name that carries a separate fork word drops it, wherever it sits: `fork-gadget.mjs` and `gadget-fork.mjs` both become `fork_gadget.mjs`. A copied folder takes the prefix and keeps the names inside it.

`node scripts/fork_rename.ts <path>...` (or `--list <file>`) renames those files and folders, rewrites, in every tracked file without a NUL byte, every import specifier from the importer's new place, every full, relative and regex-escaped path and each file name that sits beside its own file, then runs Biome's safe fixes (printing a line when a batch fails) and every generator, and writes each move to the branch's own list, `.capabilities/fork-renames/<branch>.txt`. `node scripts/fork_rename.ts --repair` reads every list and rewrites a branch's leftover old names after a rebase onto a rename.

One list per change lets two changes that each rename a file merge with no conflict. The order the lists are read in changes nothing: an old path has one new name, and a folder inside a renamed folder is repaired before the one around it. `.capabilities/fork-renames.txt` holds the renames from before each change had its own list. It takes no new line, and `--repair` still reads it.

It leaves release notes, contract changes, prompt revisions, generated files and every Android file as written, and every line upstream's own copy of a file has, so the rename adds no conflict there.

`node scripts/fork_name_check.ts` runs in `pnpm check`, `pnpm check:changed` and the branch check. A file a branch adds that upstream's tree at the commit `upstream-sync.md` names lacks fails unless its name starts with `fork_` or it is a record or a fixed name (a loader's `index.ts`, a manifest, a file inside an `.xcassets` folder); upstream's tree is read only when such a file is added, and a clone that lacks the commit fetches its trees into a throwaway repository, never its own; its message names the `fork_` name and the one command that renames it.

The check's tests write `src/core/orchestrator/cardService.ts` as their sample upstream file, never `src/core/services.ts`: the test chooser counts every path a test writes out as a file it reads, and `tests/unit-reach.test.ts` holds the tests a change to `services.ts` selects to those a change to each owner split out of it selects.

## Why

The captain's words: "I think that we should make a code change to all of our fork additions that we should name them explicitly with the fork prefix". This change builds the tool and the check; it renames no existing file. The parts that rename the fork's 845 existing files follow it, each after the one before merges.

Every change used to add its moves at the end of the one list, so any two of them clashed there, and each landing sent the waiting branches back to a rebase and a new phone run. A `merge=union` line in .gitattributes would cure that only in local merges: GitHub's merge ignores it.

## Where it lives

scripts/fork_rename.ts, scripts/fork_name_check.ts, .capabilities/fork-renames/ (written by the tool), .capabilities/fork-renames.txt (the first list), tests/fork_rename.test.ts, tests/fork_name_check.test.ts, package.json (the `check` command), docs/testing.md ("The fork's file names")

## Checked against upstream

Upstream main has no file with a `fork_` name and neither tool.

## For the merge

None for the two scripts and their tests, which are new files. Four upstream files take one small edit each: the `check` command in package.json gains one step, biome.json lists the two tests in the unit-cohort exclusions, and docs/testing.md and docs/test-cohorts.md each gain a section or a table row.
