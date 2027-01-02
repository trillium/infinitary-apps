# The fork's own pull request checks may run on its own Linux runner

- Status: kept (upstream main a5f3b9c006 has no intake kind)
- Commits: `a3d3a34a4` `9f1cad88c` `2bb64a62c` `18794764c`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `.github/workflows/contributor-agreement.yml` `.github/workflows/careful-review-check.yml` `.github/workflows/check-file-flag.yml` `.github/workflows/fork-ledger.yml` `tests/fork-intake-runners.test.ts` `tests/check-file-flag.test.ts` `docs/testing.md` `docs/public-ci.md` `release-notes/changes/intake-checks-on-the-fork-runner.json` `release-notes/changes/own-agreement-runs-skip-comment-wait.json`

## What

A new Linux job kind, `intake`, read from the repository variable `LINUX_QUEUES` like the other kinds (`docs/testing.md`, "Each Linux job's kind").
It holds four small checks that install nothing: the contributor agreement, the Careful review check and the check-file flag, which hold a write token for an outside pull request, and the fork ledger's pull request entry, which reads only.
When `LINUX_QUEUES` names `intake`, those checks take its label for this project's own pull requests, and the Careful review check and the check-file flag for a hand start too.
An outside contributor's pull request and every comment-started run keep hosted `ubuntu-24.04` whatever the variable says, and `LINUX_RUNNER` never moves them.
Unset, or a value without `intake`, keeps upstream's behavior: hosted `ubuntu-24.04`.
The contributor agreement's runs for this project's own pull requests also keep a concurrency group of their own, `contributor-agreement-own-<number>`, whatever the variable says; an outside pull request's runs and every comment's share `contributor-agreement-<number>`, as upstream's do.

## Why

The fork's project lives on a personal account, whose hosted Linux jobs share one small pool with every other project on that account.
A crew push starts several runs, and the contributor agreement and Careful review statuses that main's branch rule requires waited hours in that line behind the branch checks, while the fork's self-hosted Linux runner sat idle: since its earlier label was taken off, no job named a label it carries.
That runner's account has no passwordless sudo, so it cannot take a job that installs system packages, such as a browser's; these four checks install nothing, so they can go there.
Upstream runs every agreement event of a pull request one at a time in one group, so an own pull request's push run on the fork's runner would wait, pending, behind a comment's run that waits hours for a hosted machine, such as the one a review bot's comment starts.
An own pull request's run writes no record entry, only a success status on the newest commit, and so does a comment's run on it, so the two need not take turns; a comment's event does not say whose pull request it is, so comments keep the shared group, and an outside pull request's push still waits for an acceptance in progress.

## The fork's home settings

The fork's self-hosted Linux machine runs two runners. `lnx-infinitary-apps` carries the labels `fork-linux-light` and `fork-linux-gate`; `lnx-infinitary-apps-2` carries `fork-linux-light` only, so the small checks never wait behind a chooser that holds the first runner for about 12 minutes, and no two choosers run at once under the memory limit the runners share. `LINUX_QUEUES` reads `{"light_gate":"fork-linux-light","intake":"fork-linux-light","gate":"fork-linux-gate"}`.
`light_gate` is upstream's kind for jobs that only echo or make a few API calls, so it needs nothing installed either.
`gate` is upstream's kind for `journeys.yml`'s `choose-journeys` and `phone.yml`'s `request`: both run a chooser that the runner passed in a proof run on 2026-12-23: `choose-journeys` in about 3 minutes, with a full `pnpm install` and native builds, and `request` in about 2 minutes, writing its placement file.
The `light` kind stays hosted: in the same proof run the docs-site job took about 6 minutes, and its `check` timed out loading `/ru/install/` (the share images took 10 to 20 seconds each), while its build, test and browser start passed. Its other light jobs check out in full, which comes out thin on the runner, as described below.
Setting `LINUX_QUEUES` back to `{}` returns every one of these jobs to hosted Ubuntu.
A job sent to `fork-linux-gate` waits while the first runner is offline, since nothing else carries it.
The runner reuses one working copy for every job, and `actions/checkout` leaves an earlier job's non-cone sparse patterns on for a later full checkout, which then lacks most of the tree.
So every job that label takes checks out named paths without cone mode, or, as `choose-journeys` and the phone request do, empties its folder and fetches the whole tree with its own `git init`, which a leftover sparse pattern cannot thin. The fork ledger's entry checks out only `.capabilities/`, and `tests/fork-intake-runners.test.ts` fails when an `actions/checkout` step in a job this value sends there checks out in full or in cone mode. The one exemption is `phone.yml`'s request job's full checkout, which runs for a release's call, a wait-clock or tool request and a call by another workflow: each of the first three moves that job to hosted Ubuntu, and the test fails when a workflow calls `phone.yml` without a source commit.
The proof run also read a full checkout after a sparse one in the same working copy as thin (24,368 of 24,496 files missing), so this rule is needed.

## For the merge

`phone.yml`'s `request` job also sends a wait-clock or tool request to hosted Ubuntu in its `runs-on:` line, with a comment saying why.
The edit is one `runs-on:` line and its comment in each of three upstream workflows (`contributor-agreement.yml`'s `check`, `careful-review-check.yml`'s `check`, `check-file-flag.yml`'s `flag`), plus the closing sentence of each one's header comment, which now says it runs on GitHub's own machines for an outside pull request.
`contributor-agreement.yml` also prefixes its concurrency group with `own-` for this project's own pull request, under the same guard, with a comment saying why.
A merge of upstream that rewrites those lines must keep the guard: the job reads `intake` only when `github.event.pull_request.head.repo.full_name == github.repository`, or for a hand start.
`tests/fork-intake-runners.test.ts`, the fork's own file, evaluates each of the four jobs for this project's own pull request, an outside one, a comment and a hand start, and fails when the guard is lost; it also fails when naming `intake` moves any other job, when an own pull request's agreement runs share its comments' group, and when an outside one's do not.
Upstream's `tests/release-workflows-runners.test.ts` is unchanged: it keeps the three upstream checks in its always-hosted list, where they still pass, since its runs name no outside pull request and never set `intake`.
`tests/check-file-flag.test.ts` evaluates the flag's runner for an outside pull request instead of reading a fixed `ubuntu-24.04`, `docs/testing.md`'s kind table has an `intake` row, and `docs/public-ci.md` says the three upstream checks run an outside pull request on hosted Ubuntu; a merge that takes upstream's version of any of them must put the fork's lines back.
`fork-ledger.yml` is the fork's own file; its naming job, which pushes to main, stays on hosted Ubuntu.

## Where it lives

.github/workflows/contributor-agreement.yml, .github/workflows/careful-review-check.yml, .github/workflows/check-file-flag.yml, .github/workflows/fork-ledger.yml, tests/fork-intake-runners.test.ts, tests/check-file-flag.test.ts, docs/testing.md ("Each Linux job's kind"), docs/public-ci.md ("Outside contributors")
