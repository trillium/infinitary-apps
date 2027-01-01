# The app switch keeps a hold and the fixes a Mac must keep

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `4214646a0` `60b390227`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/app-switch.sh` `docs/rebuild.md` `tests/fork_app-switch-hold.test.ts`

## What

The fork's script that switches a Mac between two installed builds reads two files in the Mac's `.switch` folder, each written by a subcommand: a hold (daily hours with a time zone) and the fixes the Mac must keep (each with its commits). A switch or a rollback started by hand refuses inside the hold and from five minutes before it, `--wait-hold` waits for its end, and `--force` never skips it. A switch refuses a bundle whose commit descends from none of a kept fix's commits, naming the fix; rollback is exempt and says which fix goes away. The switch's own automatic return never reads the hold. The script also resolves `--repo` to its physical path and its two helper scripts compare real paths, so a linked checkout no longer skips the signing and saved-data checks.

## Why

A reviewed fix for a live freeze sat unmerged with no quick way onto the affected Mac, and a later build could bring the freeze back. This is a repo rule for the fork's own Macs, not an app change.

## Where it lives

scripts/app-switch.sh (hold, fix, enforce_hold, fixes_lacking), scripts/saved-data-facts.mjs and scripts/verify-local-codesign.mjs (real-path main check), docs/rebuild.md ("The hold", "Fixes the Mac must keep"), tests/fork_app-switch-hold.test.ts (on the stand-ins in tests/helpers/fork_appSwitchWorld.ts).

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no scripts/app-switch.sh.

## For the merge

Keep. Upstream has no equivalent.
