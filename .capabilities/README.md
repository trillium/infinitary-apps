# What this fork changed from upstream

One file per feature the fork changed, with what it does, why, the fork commits that carry it and whether upstream now replaces it.

Basis: the fork carries upstream release v0.8.25 5a1e12f1d, merged over v0.8.24 4bba6f4b7 and the rebuild on v0.8.23, in which the fork is rebuilt one commit per entry and joined to fork main by merge commits (merge/rebuild-0.8.23.md; upstream-sync.md records the upstream commit the fork carries). The entries v0.8.25's conflicts touched were checked against it, and those v0.8.24's touched against that release. An entry whose status names v0.8.23 was checked against it in that rebuild; the rest stand as checked before it, when the fork's main had upstream release v0.8.20 205dcebba merged in, after upstream main a5f3b9c006, upstream's older sync point 5eb7f2a92, and release v0.8.17 df7f49162. The statuses were first checked against upstream main 9eb601623; the 14 upstream commits after it replace nothing. v0.8.17 is an ancestor of upstream main. Every upstream commit an entry names is in upstream main a5f3b9c006, and so in v0.8.20, except 42fea9674, b63a2f111 and 2a8c0616a in the catch-up entry, which are only in upstream main a66274774, and fa34d1583 in the dugite-git-2-56 entry, which is in release v0.8.23 680875844. The v0.8.20 merge read against upstream's code only the entries its conflicts touched: card-snooze (Share takes Shift-Command-S), busy-link-keeps-up (upstream counts any byte read), your-words-act-like-clicks (upstream marks a reply spoken on a call) and one-readings-loop; every other status stands as checked against a5f3b9c006. Release v0.8.17 holds none of these: 64f3a0a2e in the limit-wait entry, 202e491df in the Update it entry and 0819078be in the catch-up entry, which are in v0.8.18 3941e74d6; 7062dd69e in the catch-up entry, which is in v0.8.19 ac237236f; and 9194a0b66 in the catch-up entry, e8824c959 in the readings-loop entry and d0e8c437d in the config-writes entry, which are in no release up to v0.8.19; and 2a8c0616a in the catch-up entry, which is in no release up to v0.8.20. The checked-against-upstream notes also name a few that are only in main (0c5730612, 0e7363d73, d3e72fc6e, f931a8f2d, 4ca7505c0, 86238d130, fb92094fc). The phone alpha entry, added after the merge, was checked against upstream main c24fdfca9; its For the merge section names four upstream commits that are only in main.

Git reports 5eb7f2a92 as the merge base, but the fork's squashed catch-up a80307f93 already carries about 160 upstream changes since it, so compare content, not the base: each entry says whether upstream's change is already in the fork.

## Result

No feature the fork still carries is replaced by upstream main or v0.8.17, except the dugite change that the fork takes from upstream main ahead of the next merge. Two earlier pieces of work were already replaced (the terminal token with a Claude accounts list, and the refused-login fix); their code had left the tree, and the upstream merge removed the leftovers that still sat at the fork's main (a script entry, two docs sections and two evidence folders). The catch-up entry's two drops, the placed-session half of bcf640bd9 and the task card reader move of 5c40db02c, were already made by a80307f93, so no drop is left after the merge. Everything else stays, and each entry's For the merge section says where upstream's changes meet it. Since that merge, upstream's action gate (64f3a0a2e) replaces the Crew actions wait, and its two-minute limit on an update's wait (202e491df) replaces Update now and the let-go card; the maintainer chose upstream's version of both at the a5f3b9c006 merge, so both are gone from the fork (limit-holds-say-their-wait.md, phone-presses-update-it.md). The fork also takes upstream's fa34d1583a ahead of the merge that brings it: dugite 3.3.4 with git 2.56.1 and configured hooks turned off in the app's own git steps, which upstream replaces whole at the next merge (dugite-git-2-56.md).

## Statuses

- kept: upstream has nothing that does what this does; carry it through the merge.
- partly superseded: upstream replaces part of it; the entry says which part to drop.
- superseded: upstream replaces all of it; drop it (or it is already gone).

## Entries

Each entry is one file here. Its first line is its title, and its head gives its status and the upstream change that replaces it. This lists them all:

```sh
grep -E '^(# |- Status:|- Upstream change:)' .capabilities/*.md
```

Never list the entries here: two changes that each add a line at the end of one shared list clash on every merge, and GitHub's merge ignores a `merge=union` setting. The fork's renamed files keep one list per change for the same reason (fork-renames/, fork-prefix-names.md).

## How it was checked

For each fork-only commit (the commits reachable from the fork's tip but not from 5eb7f2a92 or upstream main, merges and commits that touch only this folder or the release notes left out; the count is what verify.sh prints) the files it adds or edits were looked up at upstream main; added lines were compared with upstream's file; upstream's commits since the sync point were read for the same areas. A kept mark means no upstream path or commit does the same job. It is not a hunk-by-hunk review: the merge still decides every conflict.

Run `.capabilities/verify.sh` (optionally with a later fork tip as its first argument) to check that every fork commit in the range is in exactly one entry, every hash named resolves, and each entry's absent and present paths match the working tree. It needs upstream's history fetched into the repository. `fork-ledger.yml` runs it on each push to main once the naming job passes, whether or not it pushed, at the commit the naming left main at, and its failure fails that run.

## Keeping it current

Each entry's head also says its `Lifetime` (`temporary` where its For the merge section names what ends it, else `permanent`), `Remove when` and `Forwarded` (the upstream pull request or issue that carries it, or `no`). Its reason is its Why section.


[upstream-sync.md](upstream-sync.md) records the upstream commit the fork carries. An upstream take lands as a real merge commit, never a squash, so that upstream's commit is an ancestor of main and the next merge starts from the right base. Replace its hash when a merge lands.

When the fork changes a feature, add or edit its entry in the same change. A new entry's Commits line reads `none yet (named once it lands on the fork's main)`. A change that edits one existing entry leaves that line alone; one that edits several writes the same words after the names in the one entry it belongs to. When an upstream merge replaces an entry, set its status and name the upstream commit; when it is dropped, delete its file.

Nobody names a landed commit by hand. `.github/workflows/fork-ledger.yml` does it on each push to main: it writes the commit's nine characters over the words above, or after the names in the only entry the commit edited, adds the release-notes exclusion and pushes both to main. A merge that keeps a branch's commits, rather than squashing them, lands many that edit no entry, or several without marking one: each such commit goes in the entry the branch's whole change belongs to, by the same reading the pull request check gave it, and fails when that branch has no one entry or when two merged branches that brought it disagree. A rebase merge or a fast-forward push lands a branch's commits with no merge commit, so the job reads the update of main that landed them, from GitHub's record of main's newest 100 updates, as that one change; a commit pushed in an update of its own, or by a force push, is placed by itself. On a pull request into main the same workflow fails a change whose entry it could not use, and says what to write; a pull request into a temporary branch such as the rebuild branch is not checked, since that branch lands keeping its commits, which the naming names one by one on main; `pnpm check:changed` runs the same check before each push, once the branch has a commit, and `node .capabilities/name-landed.mjs --check origin/main` runs it alone.

After the naming, the same run on main checks the ledger with verify.sh, so an entry that names by hand a commit editing only this folder or the release notes, or a status line verify.sh does not read, fails the run of the push that brought it; when GitHub drops that waiting run for a newer push, the newer run, which checks the whole ledger again, fails instead. A commit that lands on main after the naming push is left to the next run, which names it first.

When the run on main fails, it names the commit it could not place. Run `git fetch origin main`, then `node .capabilities/name-commit.mjs <commit> <entry>` on a branch (`--main <ref>` if the fork's main is not `origin/main`), and land the two files it writes under a `docs(fork): name the landed ... in .capabilities` subject. It refuses, saying why, when the naming is wrong or the line carries wording it does not know.

The release note a change adds is also what people read in Settings under What's in this build: `node .capabilities/contents.mjs` prints the list a build of this checkout would carry, from the entries marked kept here and the changes not named yet.

The scripts' tests: `node --test .capabilities/test/*.test.mjs`.
| [A connected program reads the first mate's status in one call](connector-first-mate-status.md) | kept | none |
