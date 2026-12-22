# A hotfix lane builds a reviewed outage fix onto the running commit

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `c29c882d3`
- Upstream change: none
- Present in the tree: `scripts/app-hotfix.sh` `docs/rebuild.md` `tests/app-hotfix.test.ts`

## What

`scripts/app-hotfix.sh` reads the running bundle's commit from its `self-map.json`, cherry-picks the named fix commits onto it in a temporary worktree, stops for the builder when one does not apply cleanly and for the captain when the saved-data check does not say the data is the same, then builds a version named by the running build's upstream version and the time (builds-named-by-time.md) with the fork's sign hook, verifies it, installs it beside the running bundle, adds the fix to the Mac's kept list and prints the switch command. It never switches by itself. `docs/rebuild.md` ("The hotfix lane") holds the lane: what a live outage is, what starts at review pass, no merge before the live proof is accepted, and the answers on the standing yes, the hold and the nightly install.

## Why

A reviewed fix for a live freeze sat unmerged for days with no quick way onto the affected Mac, and fork main's builds refused that Mac's saved data. This is a repo rule for the fork's own Macs, not an app change.

## Where it lives

scripts/app-hotfix.sh, docs/rebuild.md ("The hotfix lane"), tests/app-hotfix.test.ts, AGENTS.md (one pointer line, shared with scripts/app-switch.sh and kept to one sentence so the file stays under its 1,200-word line).

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no scripts/app-switch.sh or scripts/app-hotfix.sh.

## For the merge

Keep. Upstream has no equivalent.
