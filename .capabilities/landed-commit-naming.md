# A push to main names its landed commits in this ledger

- Status: kept (compared with upstream main 7fdd090c2)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `.github/workflows/fork-ledger.yml` `.capabilities/name-landed.mjs` `.capabilities/ledger.mjs` `tests/fork-ledger-workflow.test.ts`

## What

On each push to the fork's main, `fork-ledger.yml` names every landed commit this ledger lacks, in the entry that commit edited, and pushes the naming commits straight to main. When main moves before the push, it names again on the newest commit. A commit it cannot place fails the run, which names the commit and the command to run.

On a pull request, it fails a change that edits no entry the naming could use and says what to write.

When main moves while a main check waits for an alpha cut, that check cancels itself only if a newer main run waits.

## Why

A squash gives a change its hash only when it lands, so each landed change needed a second pull request of its own to write that hash here.

GitHub starts no workflow for a push made with a job's own token. A naming push therefore moves main with no newer run behind it, and a main check that cancelled itself for it would have left the change unchecked.

## Where it lives

.github/workflows/fork-ledger.yml, .capabilities/name-landed.mjs, .capabilities/name-commit.mjs, .capabilities/ledger.mjs, .capabilities/test, tests/fork-ledger-workflow.test.ts

.github/workflows/alpha-wait.yml (the `ended` job), tests/release-workflows-alpha-cut.test.ts, docs/testing.md ("Main's desktop release check")

## Checked against upstream

Upstream has no ledger. Its alpha-wait.yml cancels a main check whenever main moved, so a push that changes only docs leaves the merge before it unchecked there too; the fix can be offered upstream.

## For the merge

Keep fork-ledger.yml and its lines in tests/ci-job-names.test.ts and tests/release-workflows-runners.test.ts. In alpha-wait.yml keep the listing of newer main runs before the cancellation.
