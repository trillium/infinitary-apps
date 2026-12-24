# The fork's Mac journeys run on its own Mac

- Status: kept (upstream main 105c70eef has no affected_journeys kind)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `.github/workflows/journeys.yml` `tests/fork-mac-journeys-runner.test.ts` `docs/testing.md` `release-notes/changes/mac-journeys-on-the-fork-macs.json`

## What

A new Mac job kind, `affected_journeys`, read from the repository variable `MAC_QUEUES` like the other kinds (`docs/testing.md`, "Each Mac job's kind and size").
When `MAC_QUEUES` names it, `journeys.yml`'s Mac part, `affected-journeys`, takes its label in place of the `runs-on` expression's closing `macos-15` fallback: an ordinary part, and a part holding a `PROJECT_MAC_JOURNEYS` journey when neither the `journeys` kind nor `MAC_RUNNER` is named.
That covers the branch check's call, whose placement journeys-list hands on, and a request.
Three things still come first: a call with `hosted`, which an outside contributor's pull request makes and which keeps asking for `macos-15`; a request's own `mac_runner`; and, for a `PROJECT_MAC_JOURNEYS` part, the `journeys` kind or `MAC_RUNNER`.
Unset, or a value without `affected_journeys`, keeps upstream's behavior.

## Why

From December 19 to 24, GitHub started 2 of the fork's 40 `macos-15` Mac parts that did not skip: 17 were cancelled with "The job was not acquired by Runner of type hosted even after multiple attempts" after waiting 15 minutes to 8 hours, 13 were cancelled another way (for a newer run, by hand, or with no reason given), and 8 were still waiting, so the branch check's "Journeys the change requests" stayed red with no step run.
GitHub's annotation says arm64 Macs are short; it has no fallback label, and the unplaced-job retry covers only batch branches and alpha cuts.
When a request named one of the fork's own Mac runners in `mac_runner`, the same job started within seconds and passed in 5 to 9 minutes, five times on December 24.
The kind is a new one rather than `journeys`, because `verify.yml`'s Mac lanes fall back to `journeys`, so naming it would also move main's full check's Mac lanes onto the same one runner.
GitHub's Intel label, `macos-15-intel`, was tried first: it placed a job in about 20 minutes, but the main-thread freeze journey timed out there at its 10-minute limit.

## The fork's home settings

`MAC_QUEUES` reads `{"phone":"mini-mac-phone","affected_journeys":"fork-mac-journeys"}`.
The label `fork-mac-journeys` is on one runner, on a Mac Studio with 20 cores and 64 GB whose runner takes no phone checks: a runner takes one job at a time, so that Mac runs at most one Mac part at a time.
The runner on the Mac mini that is held to one CI job at a time across all its runners stays off the label, and so does the phone checks' runner (`mini-mac-phone`), whose simulators miss their warm-up when its Mac is loaded; `docs/testing.md` sends no other kind of job to that label.
A Mac part waits while that runner is offline, since nothing else carries the label.
Setting `MAC_QUEUES` back to `{"phone":"mini-mac-phone"}` returns every Mac part to `macos-15`.
The label was added through GitHub's runner labels API, so registering that runner again drops it; the runner's own setup should carry it.

## For the merge

The edit is one term in `affected-journeys`' `runs-on:` in `journeys.yml`, `fromJSON(vars.MAC_QUEUES || '{}').affected_journeys` just before the closing `'macos-15'`, and five comment lines above it.
A merge of upstream that rewrites that line must keep the term after the `project-mac` term and before `'macos-15'`, so a hosted call and a request's `mac_runner` still come first.
`tests/fork-mac-journeys-runner.test.ts`, the fork's own file, evaluates the job for a request and a handed placement, ordinary and project-Mac parts, with the kind named, empty and unset, beside `hosted`, `mac_runner`, the `journeys` kind and `MAC_RUNNER`, and fails when naming the kind moves any other job.
`docs/testing.md` has an `affected_journeys` row in the Mac kind table and one sentence in "Journeys on the pull request"; a merge that takes upstream's version of either must put the fork's lines back.
Upstream's `tests/release-workflows-runners.test.ts` is unchanged: its queues name no `affected_journeys`, so its cases read what they read before.

## Where it lives

.github/workflows/journeys.yml (`affected-journeys`' `runs-on`), tests/fork-mac-journeys-runner.test.ts, docs/testing.md ("Each Mac job's kind and size", "Journeys on the pull request")
