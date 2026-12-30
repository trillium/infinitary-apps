# A check keeps the fork's lines in upstream's files to a small hook, and upstream's files in place

- Status: kept (compared with upstream main 80fc388ef and release v0.8.23 6808758448)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: the fork carries no line of its own in an upstream file
- Forwarded: no
- Present in the tree: `scripts/fork_pathway_check.ts` `tests/fork_pathway_check.test.ts` `.capabilities/fork-pathway-open-work.txt` `docs/testing/fork_pathway-check.md` `docs/test-cohorts/fork_pathway-check.md` `release-notes/changes/fork-pathway-check.json`

## What

`node scripts/fork_pathway_check.ts` runs in `pnpm check`, beside the name check, and so in `pnpm check:changed` and the branch check.

A file's fork lines are the lines added plus the lines removed between upstream's copy, at the commit `upstream-sync.md` names, and the fork's, by git's smallest difference. For each upstream code file a change touches (`upstream-code-files.txt`, less generated, vendored and fixture files) the check counts them at the change's base and in the working copy, uncommitted edits included, and refuses a file that carries more than 10 (`FORK_HOOK_BUDGET`) and more than at the base. It also refuses a change that deletes or renames a file upstream has, code or not. Each refusal names the file, both counts, the budget and what passes: what the change adds moves into a `fork_` file, called from one line; new types go there too, a field on one of upstream's interfaces by module augmentation; upstream's own lines and comments stay as they are.

A file already over the budget passes while a change leaves its fork lines the same or fewer. When the check began, on upstream v0.8.23, 751 of the 1,299 upstream code files the fork had changed carried more than 10 fork lines; none of them holds a change until one adds to it.

A change that moves the commit `upstream-sync.md` names is an upstream merge: each side is counted against its own commit, and the run lists the files that grew and the files upstream still has that the change drops, and refuses nothing.

A change on a branch that was open when the check began is listed the same way and refused nothing. `fork-pathway-open-work.txt` holds those branches as they stood on 29 December 2026, the day before the fork was rebuilt on v0.8.23: the 32 pull requests open then and the 202 tasks already started, 216 branches in all, each as the first 16 characters of the SHA-256 of its name, since a branch not pushed yet has no public name. Of the 32 pull requests, measured on the fork's v0.8.20 base, 19 added to upstream files already over the budget and would have been refused; 7 were upstream merges or older than the record of the commit the fork carries, and 6 passed. A branch begun after that day is not on the list and is held to the budget. The check reads the branch from `GITHUB_HEAD_REF` on a pull request and from git anywhere else, and refuses a change that adds a line to the list, so it only shrinks. A line may leave once its branch has merged or closed; the list has no other upkeep.

`node scripts/fork_pathway_check.ts --list` prints each upstream code file that carries fork lines, heaviest first.

The check reads upstream's commit only when a change touches an upstream code file or deletes or renames a file. A clone that lacks the commit fetches its trees, and the contents of only the files being counted, into a throwaway repository, never its own (`readUpstream` in `scripts/fork_name_check.ts`, which the name check reads upstream's tree through too). When upstream does not answer, the check fails and says to run it again.

## Why

The captain's rule for this fork: "never split or restructure an upstream file", and "Keep the fork's change to an upstream file as small as possible; if that change gets big, put the bulk in a file of the fork's own and leave a small hook in upstream's file". Nothing held it. A merge of upstream main computed when the check was planned hit 884 conflicts, 427 of them in upstream code files the fork had changed, and the more fork lines a file carried the likelier it conflicted: 19% of the files with 10 or fewer, 68% of those with more than 200. Of the 2,971 files the fork had added, 2 conflicted. The captain picked the budget of 10 on the check's plan: room for an import, a call and a field.

## Where it lives

scripts/fork_pathway_check.ts, scripts/fork_name_check.ts (`readUpstream`), scripts/upstream-files.ts (`carriedCommitIn`), .capabilities/fork-pathway-open-work.txt, tests/fork_pathway_check.test.ts, package.json (the `check` command), biome.json (the unit-cohort exclusions), docs/testing/fork_pathway-check.md, docs/test-cohorts/fork_pathway-check.md

## Checked against upstream

Upstream main has no check of a fork's lines and no file named for one.

## For the merge

None for the script, its test and its two doc pages, which are new files. Two upstream files take one line each: the `check` command in package.json gains one step, and biome.json lists the test in the unit-cohort exclusions. The merge itself moves the commit `upstream-sync.md` names, so the check lists what it grew and refuses nothing. Once the pull requests and tasks open when the check began have merged or closed, `fork-pathway-open-work.txt` can be emptied.
