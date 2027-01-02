# A whole upstream release's end-to-end run gets enough Linux and Mac parts

- Status: kept (compared with upstream main 134af6608)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream splits a request's Mac part by the journeys it edits
- Forwarded: no
- Present in the tree: `scripts/fork_journey-parts.ts` `docs/testing/fork_journey-parts.md` `tests/fork_journey-parts.test.ts` `tests/fixtures/journey-timing/fork_upstream-release.json` `release-notes/changes/fork_journey-parts.json`

## What

After upstream's scripts/journey-budget.ts placed a journeys request, the chooser action runs scripts/fork_journey-parts.ts, which gives a large change more jobs and leaves every other placement alone.

The Mac part is one job up to 20 edited journeys, then one job for every 20, at most five (`macParts`). Each holds an even share of the edited and the other journeys of both lanes. A lone job keeps its name and artifact names; one of several carries its part in both.

The Linux parts on GitHub's machines are upstream's five at most, until the change passes 200 file runs, an edited journey counting its three rounds; then one for every 40, at most 20 (`largeLinuxParts`).

## Why

The fork merges each upstream release as one change. Pull request 569 (v0.8.25) named 574 journeys and edited 62 of them. Its run 53231234958 had one Mac job, which ran out of its 90 minutes with no failed test, and five Linux parts, whose one parallel part was still in its third round at 90 minutes when the run stopped.

On the Mac, 22 minutes went to the tests that need a Mac in all 574 files, and the rest to the edited files, which run every test there once more. Upstream edits that many journeys in no single change, so its one Mac job is enough for it.

## Where it lives

scripts/fork_journey-parts.ts, .github/actions/choose-journeys/action.yml (one command in `select`, the `mac` output and placement key), .github/workflows/journeys.yml (`affected-journeys`: its matrix, name, `FILES` and two artifact names), docs/testing/fork_journey-parts.md, tests/fork_journey-parts.test.ts, tests/journeys-placement-handoff.test.ts, tests/release-workflows-public-admission.test.ts, tests/release-workflows-verify-evidence.test.ts

## Checked against upstream

Upstream main 134af6608 has one Mac job for every request. That commit, which is in no release the fork carries, starts up to 20 Linux parts for every hosted request with no batch's times.

## For the merge

Keep the command after journey-budget.ts in the chooser's `select` step, the `mac` output and placement key, and the four places in `affected-journeys` that read it. Keep `matrix: {}` in the two contexts of tests/journeys-placement-handoff.test.ts. Keep a key in the matrix entry of a lone Mac job: GitHub starts no job for `[{}]`.

Once upstream's 134af6608 arrives, journey-budget.ts itself starts up to 20 Linux parts for a hosted request with no batch's times. The fork has no batch and no passing verify.yml run, so every journey counts as six minutes there, and an ordinary change would start a part for nearly each file it names, where the fork's own runs measured about half a minute a file. Decide then whether `largeLinuxParts` also holds such a change to five parts.
