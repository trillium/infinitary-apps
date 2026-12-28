# The merge helper for the nightly upstream merge

- Status: kept (fork-only tooling; upstream has nothing like it and never will)
- Commits: none (a commit that edits only this folder needs no entry)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `.capabilities/merge/merge-helper.mjs` `.capabilities/merge/README.md` `.capabilities/merge/lib/route.mjs` `.capabilities/merge/lib/local.mjs` `.capabilities/merge/lib/threeway.mjs` `.capabilities/merge/lib/hunks.mjs`

## What

One command, run before any model on a task branch from the fork's main, that does the parts of an upstream merge that need no judgment: it records the carried upstream commit, turns on rerere with a shared cache trained on past upstream merges, takes upstream's side of generated files and regenerates them, merges the translation catalogs by key, splices the fork's sections into the translated docs pages and stamps them, checks that no fork line or entry anchor was lost, and prints the conflicts left as JSON. A second command, `route`, labels each hunk of the hand files with rules and a local model, writes only the hunks both call safe, has the local model propose the rest, and lists every written hunk and proposal for a stronger model to review.

## Why

The nightly merge's 149 conflicted files held 96 that need no model (generated files, catalogs, translated pages) and 53 hand files. A model spent its time on all 149.

## Where it lives

.capabilities/merge/ (merge-helper.mjs, lib/, README.md, test/)

## Checked against upstream

Upstream has no such folder.

## For the merge

Keep. The folder is not in upstream, so it never conflicts.
