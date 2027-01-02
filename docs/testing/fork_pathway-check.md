# The fork's lines in upstream's files

Repo rule: this is a check on this repository's own changes, and no app behavior reads it.

`node scripts/fork_pathway_check.ts` runs in `pnpm check`, beside the name check, and so in `pnpm check:changed` and the branch check.
It holds the captain's rule for this fork: the fork's change to an upstream file stays a small hook, with the bulk in a `fork_` file, and an upstream file is never split, moved or deleted.
A file's fork lines are the lines added plus the lines removed between upstream's copy,
at the commit `.capabilities/upstream-sync.md` names,
and the fork's,
by git's smallest difference;
a rewritten line counts twice.
For each upstream code file a change touches (`.capabilities/upstream-code-files.txt`,
less generated,
vendored and fixture files),
the check counts them at the change's base and in the working copy,
uncommitted edits included.
It refuses a file that carries more than `FORK_HOOK_BUDGET`, the captain's pick of 10, and more than at the base.
A file already over the budget passes while a change leaves its fork lines the same or fewer, so the files over it when the check began hold no change until one adds to them.
It also refuses a change that deletes or renames a file upstream has, code or not.
Each refusal names the file,
both counts,
the budget and what passes:
what the change adds moves into a `fork_` file,
called from one line;
new types go there too,
a field on one of upstream's interfaces by module augmentation;
upstream's own lines and comments stay as they are.
A change that moves the commit `upstream-sync.md` names is an upstream merge:
each side is counted against its own commit,
and the run lists the files that grew and the files upstream still has that the change drops,
and refuses nothing.
A change on a branch that was open when the check began is listed the same way and refused nothing:
`.capabilities/fork-pathway-open-work.txt` holds the branch of each pull request open then and of each task already started,
as the first 16 characters of the SHA-256 of its name,
since a branch not pushed yet has no public name.
The check reads the branch from `GITHUB_HEAD_REF` on a pull request and from git anywhere else, and refuses a change that adds a line to that list, which only shrinks.
`node scripts/fork_pathway_check.ts --list` prints each upstream code file that carries fork lines, heaviest first.
The check reads upstream's commit only when a change touches an upstream code file or deletes or renames a file,
and as the name check reads it:
a clone that lacks the commit fetches its trees,
and the contents of only the files being counted,
into a throwaway repository.
When upstream does not answer, no list can stand in for a file's contents, so the check fails and says to run it again; an upstream merge only says so.
A checkout of main differs from its base in nothing, so main's own checks never read a file for it.
A test file the fork adds that needs a Mac is listed in `scripts/fork_mac-unit-tests.ts`,
which upstream's reviewed list in `scripts/mac-unit-tests.ts` holds through one line,
so that list gains no fork line for it.
A unit test file the fork adds that runs in `unit-isolated` is listed the same way in `tests/helpers/fork_isolatedUnitFiles.ts`,
which `isolatedUnit` in `vitest.config.ts` holds through one line.
