# A hotfix lane builds a reviewed outage fix onto the running commit

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `c29c882d3` `5aaebc5e1`
- Upstream change: none
- Present in the tree: `scripts/fork-settle-fixes.mjs` `scripts/app-hotfix.sh` `docs/rebuild.md` `tests/app-hotfix.test.ts`

## What

`scripts/app-hotfix.sh` reads the running bundle's commit from its `self-map.json`, cherry-picks the named fix commits onto it in a temporary worktree, stops for the builder when one does not apply cleanly and for the captain when the saved-data check does not say the data is the same, then builds a version named by the running build's upstream version and the time (builds-named-by-time.md) with the fork's sign hook, verifies it, installs it beside the running bundle, adds the fix to the Mac's kept list and prints the switch command. It never switches by itself. `docs/rebuild.md` ("The hotfix lane") holds the lane: what a live outage is, what starts at review pass, no merge before the live proof is accepted, and the answers on the standing yes, the hold and the nightly install.

The test's signing-failure case turns commit signing on in git's environment config, in entries after the test run's own, since the run turns signing off there (upstream's `tests/helpers/runnerGitSettings.ts`) and git's environment config outranks the scratch repository's settings.
The test's runs of the script end by the wall cap of its budget (`waitCap` in `tests/helpers/loadClock.ts`), since a spawnSync holds the event loop and the test's own limit, on the load clock, cannot end it.

`--pr <number>` keeps the fix's pull request with it, so the release job's settle step (`scripts/fork-settle-fixes.mjs`) adds the merge commit once the pull request merges and a kept fix stops refusing main's builds without a hand `fix add`. It is optional, since the pull request may open after the build.

## Why

A reviewed fix for a live freeze sat unmerged for days with no quick way onto the affected Mac, and fork main's builds refused that Mac's saved data. This is a repo rule for the fork's own Macs, not an app change.

With the signing setting in the scratch repository's config, upstream v0.8.20's runner settings won over it: the cherry-pick committed unsigned, the script exited 0, and the case failed in every test run, which also stopped `pnpm test:repeats` in its readers stage for a change that reaches `scripts/app-switch.sh`.
A 45-second wall-clock limit on the script then ended one run in ten of that case on a Mac whose load was about 30 per processor, after the script's first line.

## Where it lives

scripts/app-hotfix.sh, docs/rebuild.md ("The hotfix lane"), tests/app-hotfix.test.ts, AGENTS.md (one pointer line, shared with scripts/app-switch.sh and kept to one sentence so the file stays under its 1,200-word line).

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no scripts/app-switch.sh or scripts/app-hotfix.sh.

## For the merge

Keep. Upstream has no equivalent.

Upstream's test runner puts its git settings in git's environment config, above every settings file, from v0.8.20 on; a case here that needs git to sign or refuse puts its own settings after them.
