# A self-hosted runner's journeys checkout keeps main's history between jobs

- Status: kept (upstream main 7190df1b72 has no kept history)
- Commits: `e6e5f682d` `3e6994989` `854f07275`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `tests/journey-checkouts-kept.test.ts` `release-notes/changes/kept-journey-history.json` `release-notes/changes/kept-phone-request-history.json`

## What

On a self-hosted runner, the `journey-checkout` step of `journeys.yml`, which the journey chooser and the Mac selected journeys share, keeps `main`, the batch branches and the release tags in `journey-history.git` beside the runner's workspace folder.
`phone.yml`'s `request` job's checkout step borrows the same copy, and fetches its practice versions and the requested commit itself, since no branch holds them.
Each job fetches into that copy first and the fresh checkout borrows its objects through `objects/info/alternates`, so it downloads only the commits the runner lacks, besides the requested version's own.
The checkout's refs stay those of a fresh checkout, since the checkout itself is still made afresh and fetched from the project.
A kept copy git cannot update is deleted and that job fetches in full, and so is the copy beside a source fetch that fails, whose next try starts a fresh checkout without it.
A hosted runner keeps nothing and fetches as before.

## Why

Every Mac journeys job on the fork's self-hosted Macs deleted its checkout and fetched `main`'s whole history, the batch branches and the release tags again: in run 51267107545 that step took about 2 minutes on a self-hosted Mac.
Keeping the checkout's own `.git` would not have lasted: the root keep-awake checkout of this job, and of `phone.yml`'s jobs on the same Macs, cleans the workspace and removes `Application Support/` (that run's log reads `Removing Application Support/`).

## Where it lives

.github/workflows/journeys.yml (the `journey-checkout` anchor), .github/workflows/phone.yml (the `request` job's checkout step), tests/journey-checkouts-kept.test.ts (listed in biome.json's integration exclusions), the hosted case's `RUNNER_ENVIRONMENT` in tests/journey-checkouts.test.ts, docs/testing.md ("A pushed branch"), docs/test-cohorts.md, release-notes/changes/kept-journey-history.json

## Checked against upstream

Upstream main 7190df1b72 has the same `journey-checkout` step without the kept copy: every job deletes the checkout, runs `git init` and fetches the whole narrow ref set, on self-hosted runners too, so the change can be offered upstream.

## For the merge

Keep the kept-copy block after `fetch()` and the fresh restart in the retry loop through a conflict in the `journey-checkout` anchor.
The failed-fetch scenario at the end of tests/journey-checkouts-kept.test.ts fails a merge that keeps the copy when a source fetch fails or drops the retry's fresh checkout, so a conflict that loses either fails there.
If upstream changes the step's ref set, give the kept copy's fetch the same refs, the requested version left out; a narrower kept set only makes the checkout fetch more itself.
Keep `RUNNER_ENVIRONMENT: github-hosted` in the existing case of tests/journey-checkouts.test.ts, so a run of it on a self-hosted machine reads the hosted path it asserts.
