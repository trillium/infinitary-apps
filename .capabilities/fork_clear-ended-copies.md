# A phone request clears the project copies ended comparisons left on its runner

- Status: kept (compared with upstream release v0.8.25 5a1e12f1d)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/fork_clear-ended-copies.ts` `tests/fork_clear-ended-copies.test.ts` `docs/test-cohorts/fork_clear-ended-copies.md` `release-notes/changes/fork_clear-ended-copies.json`

## What

`phone.yml`'s `request` job first removes each `phonefiles-*` folder in the computer's `infinitary-runs` whose process has ended, and a cancelled request removes its own the same way before its job ends.
A folder whose process still runs stays, and so does every other kind of run folder.
A folder that cannot be removed is named in the log and fails no request.
A hosted runner starts with none of these folders, so there the steps find nothing; the phone release's call, which compares nothing, skips both.

## Why

Since the phone's generated files left git, the chooser writes an earlier version's in a scratch checkout with its packages, 3.4 GB on Linux.
A cancelled job is killed before `withCommandScratch` can remove that checkout.
The tests' own sweep clears such a folder at the next test run on the computer, but the fork's Linux runner runs no tests.
Two cancelled requests (runs 53214343836 and 53222583631) left 6.8 GB there, and its disk read 98% full.

## Where it lives

scripts/fork_clear-ended-copies.ts, .github/workflows/phone.yml (two steps of the `request` job), tests/helpers/runTempRoot.ts (`clearAbandoned` and `warnKept` are exported), tests/fork_clear-ended-copies.test.ts (listed in biome.json's integration exclusions), docs/testing/leftover-run-folders.md, docs/test-cohorts/fork_clear-ended-copies.md, release-notes/changes/fork_clear-ended-copies.json

## Checked against upstream

Upstream release v0.8.25 makes the same checkout and has no step that clears one a killed comparison left.

## For the merge

Keep the two steps: the first after the job's `setup-node` and before its chooser, the second right after the chooser.
Name no `runner` value in the first step's `if:`, since tests/phone-ci.test.ts evaluates this job's conditions without one and that upstream file is at its budget of fork lines.
Keep `clearAbandoned` and `warnKept` exported from tests/helpers/runTempRoot.ts.
If upstream names the comparison's folder something other than `phonefiles`, give the script the new name; the test makes its folders through the chooser's own comparison, so it fails until then.
