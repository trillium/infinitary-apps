# The size check leaves upstream's files alone and holds the fork's own

- Status: kept (compared with upstream main a46cd095e)
- Commits: `cdbff6444`
- Upstream change: none
- Present in the tree: `scripts/upstream-files.ts` `scripts/refresh-upstream-files.ts` `scripts/main-thread-waits.ts` `scripts/main-thread-files.json` `tests/main-thread-waits.test.ts` `.capabilities/upstream-code-files.txt` `tests/upstream-files.test.ts` `release-notes/changes/size-check-leaves-upstream-files.json`

## What

The size check's ceiling (`pnpm check`), its headroom (the branch check and `pnpm check:changed`), and its warning line and split list (main's `size-warning` run, whose red run starts split tasks) leave out each code file upstream has. `--list` still prints every file over the ceiling.

A fork change that pushes an upstream file past 1,800 or 2,000 lines passes. Every other code file is the fork's own and keeps every limit; a file a fork change adds is the fork's own from its first change.

`.capabilities/upstream-code-files.txt` lists upstream's code files at the upstream commit the fork carries, under a line naming that commit. `node scripts/refresh-upstream-files.ts [<upstream commit>]` rewrites it from that commit's tree, reading only trees. The merge helper runs it at step 3 with the merge's upstream side and stages it, and again at `finish`.

## Why

The captain's rule for this fork: "never split or restructure an upstream file to meet the file-size limit. If the fork's lines push an upstream file over the limit, going over is fine. ... The limit still applies to files the fork itself owns." Upstream may refactor the same file differently, so a split on the fork's side makes every later merge harder.

At the fork's main 17d752d77, `--warn` named 41 upstream files within 25 lines of the warning line, so every push to main failed `size-warning` and offered upstream files for splitting, and a fork change that added a line to one of the upstream files at 1,800 lines, such as `src/core/services.ts`, failed its headroom.

## Where it lives

scripts/upstream-files.ts (the list's reader, `exceptUpstream`, `forkOwnedSizes`), scripts/refresh-upstream-files.ts, .capabilities/upstream-code-files.txt, tests/upstream-files.test.ts

scripts/main-thread-waits.ts (`upstreamExemption`, which exempts upstream's code files from the synchronous-call rise only in a change that moves the list's upstream commit, and `readBaseUpstreamList`), tests/main-thread-waits.test.ts (the rise cases), scripts/main-thread-files.json (the ledger counts upstream's files too)

scripts/file-sizes.ts (the `forkOwnedSizes` import and the four readings in its main block that call it)

.capabilities/merge/merge-helper.mjs (`UPSTREAM_FILES_REFRESH` in `runGenerators`), .capabilities/merge/README.md (step 3), .capabilities/merge/test/helper.test.mjs, .capabilities/upstream-sync.md (step 5), docs/testing.md ("The size check")

## Checked against upstream

Upstream main a46cd095e's scripts/file-sizes.ts has no exemption and no list of another tree's files; its main block now calls an exported `treeSizes(root)` in place of the local `treeSizes()`.

## For the merge

The next merge conflicts in scripts/file-sizes.ts's main block, where upstream changed the same four calls to `treeSizes(root)`: keep upstream's call inside the fork's `forkOwnedSizes(root, ...)`, with `OVER_CEILING` as the third argument for the ceiling reading only, and keep the `forkOwnedSizes` import and its comment.

The merge helper rewrites the list against the merge's upstream side; the merge then records the same commit in upstream-sync.md, and `tests/upstream-files.test.ts` fails until both name it.
