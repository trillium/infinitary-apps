# The fork's merge helper

Fork-only tooling for the nightly upstream merge. It never goes upstream. It runs before any model, on a task branch from the fork's main, and does everything about a merge that needs no judgment, so a model only meets the hunks that do.

```
node .capabilities/merge/merge-helper.mjs run [--fetch] [--upstream <ref>] [--out <file>] [--compare <commit>]
node .capabilities/merge/merge-helper.mjs route [--out <file>] [--model <name>] [--ollama <url>] [--no-model] [--no-propose] [--dry-run]
node .capabilities/merge/merge-helper.mjs finish [--out <file>]
node .capabilities/merge/merge-helper.mjs check --result <commit> [--ours <commit>] --upstream <ref>
```

It needs Node 24 or newer and a clean working tree. `--upstream` defaults to `upstream/main`; `--fetch` runs `git fetch upstream` first. `--compare <commit>` adds to the output every catalog, generated and translated file whose staged content differs from that commit, which is how a replay is checked against a merge already made.

## What `run` does

1. Reads the upstream commit in `upstream-sync.md` and records it with `git merge -s ours` unless it is already an ancestor. Then it merges upstream, leaving the merge uncommitted.
2. Turns rerere on, with its cache in the repository's shared git folder (`rr-cache`, which every worktree uses), and trains it from past upstream merges on the fork: the commits in `train-commits.txt`, then merge commits whose second parent is upstream history, skipping a merge whose first parent is upstream history and one that kept its first parent's tree (a `merge -s ours` record). A merge already learned is not replayed (`merge-helper-trained` in the git folder). `--train <commit>` adds a merge to learn from and `--train-limit <n>` (default 10) caps the merges found by looking; `--no-train` skips training; `--no-rerere` skips rerere entirely.
3. For each conflicted file `.gitattributes` marks generated, takes upstream's side. Then it rewrites the fork's English-only lists against upstream with `node scripts/refresh-english-only.ts <upstream>` and stages them, so the message check lets a language lack only what the merged fork has and upstream does not (`docs/i18n.md`, "Translating"). It rewrites the list of upstream's code files, which the size check leaves alone, with `node scripts/refresh-upstream-files.ts <upstream>` and stages it too (`docs/testing.md`, "The size check"). Then it runs the generators under Node 24: `pnpm generate:messages`, `pnpm generate:contract`, and `node scripts/generate-phone-{cards,settings,theme,scene,conversation}.ts` and `generate-runbook-parts.ts`. 
4. Merges each `src/shared/i18n/messages/**` catalog by key, the conflicted ones and the ones git merged cleanly: keys either side added stay, a key both changed takes upstream's value, a key the fork deleted goes unless upstream changed it. A key upstream deleted stays, since the fork's code may still read it; the output lists them so a reviewer can drop the unused ones.
5. For each conflicted translated docs page, takes upstream's page and splices in what the fork added or edited in its own copy since the merge base, anchored on the lines before it. A fork change that finds no place is reported (`docSpliceNotes`), never guessed. Then it runs `node scripts/docs-site-languages.ts --stamp` on the page, once its English page has no conflict markers.
6. Survival check: for each file the fork changed, the fork's added lines must still be in the result (compared by trimmed line against the merge base), and a line the fork removed must not come back. It skips the files with their own rules above (generated files, catalogs, translated pages) and `.capabilities`. Every `.capabilities` entry's `Present in the tree` paths must exist. Each lost line or path is named. It cannot tell an intended drop from a loss, so a reviewer reads each one.
7. Prints the conflicts left as JSON on stdout: per file, each hunk's base, fork and upstream text, and the `.capabilities` entries naming the file or its folder. A file counts as rerere-resolved only when rerere ran, git left it with both sides and no markers, and `git rerere remaining` does not list it; a delete conflict or binary file stays a conflict. Hand files rerere resolved are staged and listed separately (`handFilesRerereResolved`), after the helper's own rules ran on generated, catalog and translated paths, because rerere would otherwise skip them.

Exit status: 0 when nothing needs attention; 1 when a fork line or anchor was lost, a generator failed with no hand conflict to explain it, a docs change found no unambiguous place (`docSpliceNotes`) or a stamp failed; 2 when the helper itself stopped (no upstream ref, dirty tree, merge failed). Conflicts left are not an error. A generator that cannot run while hand conflicts remain is listed as pending and waits for `finish`.

## What `route` does

`route` runs after `run`, on the hand files that still hold diff3 conflict markers. It labels every hunk, writes only the safe ones, and prints a work list and a review list as JSON. It needs a merge in progress and Node 24.

1. Rules label a hunk. The script reads the hunk's base, fork and upstream text as trimmed lines and gives a reason a hunk needs judgment: both sides edited the same base lines, a side's added lines use a name the other side removed, one side deleted lines the other built on, and the like. The script also writes the hunk by the plain 3-way rule: keep every line either side added, drop every line either side deleted, the fork's lines first at one place. A run both sides wrote identically is written once. A hunk the script cannot write exactly this way is judgment.
2. The local model (qwen3-coder:30b through Ollama at `127.0.0.1:11434`, temperature 0, one try) is shown the hunk with the script's draft and answers SAFE or JUDGMENT. Only a plain SAFE counts as a yes.
3. A hunk is safe only when both labelers say so. The script writes it in place of its markers. Every other hunk keeps its markers and goes on the work list with its reasons. Each labeler alone misses cases the other catches, which is why both must agree; neither is trusted to be right, which is why every written hunk is reviewed.
4. For each work-list hunk the model proposes a merge. It is shown each side's change to the base as a diff, told that a line either side removed stays removed, and asked for only the lines that replace the base. Its answer is checked for a kept deleted line, a repeated context line and a dropped added line; a failed check is sent back with the line named, up to two times; repeated context lines are then cut. A proposal is never written into a file: it is a hint with its checks.
5. The review list holds every hunk the script wrote and every proposal, with the base, fork and upstream text, for a stronger model to read. A hunk the script wrote can still be wrong (a condition upstream added that the fork's new lines should carry, an import of a file upstream folded away), and a proposal can pass every check and still be wrong, so nothing on it is accepted unread. The work list is the hunks that model writes or settles.

A file whose every hunk the script wrote has no markers left and is listed in `resolvedFiles`; `finish` stages it. After a model call fails mid-run, hunks already written stay written, the rest go to the work list, proposals stop, and `modelNote` says why. With the model service unreachable or without the model, `route` writes nothing and lists every hunk. `--no-model` does the same on purpose, `--no-propose` skips step 4, `--dry-run` writes no file, `--model` and `--ollama` name another model or service.

`finish` is for after the hand files are resolved: it does not touch catalogs again, so an edit made after `run` stays; it regenerates, stamps the translated pages `run` spliced (and only those, since a stamp says a translator re-read the page), and repeats steps 6 and 7. `check --result <commit>` runs the survival check on a result that is already a commit, against its two parents unless `--ours` and `--upstream` name others.

## Tests

`node --test .capabilities/merge/test/*.test.mjs`
