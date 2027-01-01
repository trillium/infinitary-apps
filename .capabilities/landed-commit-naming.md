# A push to main names its landed commits in this ledger

- Status: kept (compared with upstream main 7fdd090c2)
- Commits: `b3cbaa7e5` `eb24a7dca` `66b03926b` `3a5080d34` `e2139b9db` `b1e25c90e` `3d25b44bd` `f71eb22bc` `c54cf10fa` `8710f5f71`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `.github/workflows/fork-ledger.yml` `.capabilities/name-landed.mjs` `.capabilities/ledger.mjs` `.capabilities/verify.sh` `.capabilities/test/fixture.d.mts` `tests/fork-ledger-workflow.test.ts`

## What

On each push to the fork's main, `fork-ledger.yml` names every landed commit this ledger lacks, in the entry that commit edited, and pushes the naming commits straight to main. A commit that a merge on main's own line brought in, and that edits no entry or several without marking one, is named in the entry its merged branch's whole change belongs to; each branch of a merge of several is read on its own. Any other such commit is named in the entry the whole change of the update that landed it belongs to, read from GitHub's record of main's newest 100 updates, so a rebase merge or a fast-forward push of a branch is named as its squash would be; an update a force push made, or one a later force push took off main, is not read. When main moves before the push, it names again on the newest commit. A commit it cannot place fails the run, which names the commit and the command to run.

The fork's main is locked by a ruleset that requires the pull request's code checks and ledger entry. GitHub does not let a personal repository exempt the job from it, so before pushing, the job puts its naming commit on `tmp/ledger-naming` and marks both checks passed on it. `tests/fork-ledger-workflow.test.ts` holds the job's permissions to that.

Once the naming job passes, whether or not it pushed, the same run checks out the commit the naming left main at, with the whole tree and upstream's main, and runs `.capabilities/verify.sh`. Each fault it finds fails the run: a commit named twice or not at all, an entry that names a commit editing only this folder or the release notes, a status line it does not read, or an absent or present path that does not match the tree. A commit that lands after the naming push is left to the next run.

On a pull request into main, it fails a change that edits no entry the naming could use and says what to write. A pull request into a temporary branch such as the rebuild branch is not checked: that branch lands keeping its commits, and the naming names them one by one on main, so the pull request is never one squashed change. `pnpm check:changed` runs the same check before each push, whenever it runs its release-notes check, in a checkout that has this folder. When a fork checkout's `origin` is the upstream project and its local `main` is the fork's main, the `forkLedger` step measures the branch from the fork's main (the newer of the merge bases with `origin/main` and `main`) rather than from upstream's main.

When main moves while a main check waits for an alpha cut, that check cancels itself only if a newer main run waits.

## Why

A squash gives a change its hash only when it lands, so each landed change needed a second pull request of its own to write that hash here.

A crewmate who opened the pull request first learned of the missing entry from a failed check: 24 runs on 24 branches in the week to 2026-12-24.

A merge that keeps a branch's commits lands each of them as it was, and most of a branch's later commits edit code alone. The pull request check reads the branch's change as a whole, so the naming reads it the same way; before it did, two such merges left 119 commits it could not place, and every main run after them failed. A rebase merge or a fast-forward push leaves no merge commit to read the branch from, only main's update. A run's own push is not enough: GitHub drops a waiting run for a newer one, and 34 of the 100 main runs before this change were dropped, so the naming reads GitHub's record of main's updates.

verify.sh ran only when someone ran it by hand. On one main it printed 133 faults while every check on main passed: 13 commits that entries had named by hand over many pull requests, although each edited only the ledger, and one status line it could not read, beside 119 commits a merge had left unnamed.

GitHub starts no workflow for a push made with a job's own token. A naming push therefore moves main with no newer run behind it, and a main check that cancelled itself for it would have left the change unchecked.

## Where it lives

.github/workflows/fork-ledger.yml, .capabilities/name-landed.mjs, .capabilities/name-commit.mjs, .capabilities/ledger.mjs, .capabilities/verify.sh, .capabilities/test, tests/fork-ledger-workflow.test.ts

scripts/check-changed.ts (the `forkLedger` step, `baseRef`), tests/check-changed-base.test.ts, tests/fork-ledger-check-changed.test.ts, docs/testing.md ("Where the heavy checks run")

.github/workflows/alpha-wait.yml (the `ended` job), tests/release-workflows-alpha-cut.test.ts, docs/testing.md ("Main's desktop release check")

## Checked against upstream

Upstream has no ledger. Its alpha-wait.yml cancels a main check whenever main moved, so a push that changes only docs leaves the merge before it unchecked there too; the fix can be offered upstream.

## For the merge

Keep fork-ledger.yml and its lines in tests/ci-job-names.test.ts and tests/release-workflows-runners.test.ts, the verify job's among them. In scripts/check-changed.ts keep `forkLedger` beside `releaseNotes` in both places that push it, and keep `baseRef` choosing the newer merge base where upstream's check-changed.ts meets this fork's. Keep the biome.json line for tests/check-changed-base.test.ts and the lines for tests/fork-ledger-check-changed.test.ts and tests/fork-ledger-workflow.test.ts in biome.json and docs/test-cohorts.md. In alpha-wait.yml keep the listing of newer main runs before the cancellation.
