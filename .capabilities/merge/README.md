# The fork's merge helper

Fork-only tooling for the nightly upstream merge. It never goes upstream. It runs before any model, on a task branch from the fork's main, and does everything about a merge that needs no judgment, so a model only meets the hunks that do.

```
node .capabilities/merge/merge-helper.mjs run [--fetch] [--upstream <ref>] [--out <file>]
node .capabilities/merge/merge-helper.mjs finish [--out <file>]
node .capabilities/merge/merge-helper.mjs check --result <commit> [--ours <commit>] --upstream <ref>
```

It needs Node 24 or newer and a clean working tree. `--upstream` defaults to `upstream/main`; `--fetch` runs `git fetch upstream` first.

## What `run` does

1. Reads the upstream commit in `upstream-sync.md` and records it with `git merge -s ours` unless it is already an ancestor. Then it merges upstream, leaving the merge uncommitted.
2. Turns rerere on, with its cache in the repository's shared git folder (`rr-cache`, which every worktree uses), and trains it from past upstream merges on the fork: the commits in `train-commits.txt`, then merge commits whose second parent is upstream history. A merge already learned is not replayed (`merge-helper-trained` in the git folder). `--no-train` skips training; `--no-rerere` skips rerere entirely.
3. For each conflicted file `.gitattributes` marks generated, takes upstream's side. Then it runs the generators under Node 24: `pnpm generate:messages`, `pnpm generate:contract`, `node scripts/generate-phone-cards.ts`, `node scripts/generate-phone-settings.ts`. A generator reads the merged sources, so when `src/shared` still has hand conflicts it fails; run `finish` after they are resolved.
4. Merges each conflicted `src/shared/i18n/messages/**` catalog by key: keys either side added stay, a key both changed takes upstream's value, a key one side deleted goes unless the other changed it.
5. For each conflicted translated docs page, takes upstream's page and splices in what the fork added or edited in its own copy since the merge base, anchored on the lines before it. A fork change that finds no place is reported (`docSpliceNotes`), never guessed. Then it runs `node scripts/docs-site-languages.ts --stamp` on the page, once its English page has no conflict markers.
6. Survival check: for each file the fork changed, the fork's added lines must still be in the result (compared by trimmed line against the merge base), and a line the fork removed must not come back. Every `.capabilities` entry's `Present in the tree` paths must exist. Each lost line or path is named, and the exit status is 1.
7. Prints the conflicts left as JSON on stdout: per file, each hunk's base, fork and upstream text, and the `.capabilities` entries naming the file or its folder. Conflicts left are not an error; the exit status is 0 when nothing was lost.

`finish` is for after the hand files are resolved: it regenerates, stamps the translated pages the merge changed, and repeats steps 6 and 7. `check` runs the survival check on a result that is already a commit.

## Tests

`node --test .capabilities/merge/test/*.test.mjs`
