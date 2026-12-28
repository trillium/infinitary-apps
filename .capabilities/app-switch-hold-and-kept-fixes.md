# The app switch keeps a hold and the fixes a Mac must keep

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `4214646a0` none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `scripts/fork_settle-fixes.mjs` `tests/fork_settle-fixes.test.ts` `scripts/app-switch.sh` `docs/rebuild.md` `tests/app-switch.test.ts`

## What

The fork's script that switches a Mac between two installed builds reads two files in the Mac's `.switch` folder, each written by a subcommand: a hold (daily hours with a time zone) and the fixes the Mac must keep (each with its commits). A switch or a rollback started by hand refuses inside the hold and from five minutes before it, `--wait-hold` waits for its end, and `--force` never skips it. A switch refuses a bundle whose commit descends from none of a kept fix's commits, naming the fix; rollback is exempt and says which fix goes away. The switch's own automatic return never reads the hold. The script also resolves `--repo` to its physical path and its two helper scripts compare real paths, so a linked checkout no longer skips the signing and saved-data checks.

`fix add <name> <commit>... --pr <number>` keeps the fix's pull request as a `pr=<number>` word on its line, which an older copy skips as a commit it does not know. `scripts/fork_settle-fixes.mjs`, which a release job runs before it builds, reads each such pull request through the forge tools and adds the merge commit with `fix add` once it merged; while fork main lacks a kept fix it exits 10 and the job builds nothing, naming the fix and its pull request.

## Why

A reviewed fix for a live freeze sat unmerged with no quick way onto the affected Mac, and a later build could bring the freeze back. This is a repo rule for the fork's own Macs, not an app change.

## Where it lives

scripts/app-switch.sh (hold, fix, enforce_hold, fixes_lacking), scripts/fork_settle-fixes.mjs, tests/fork_settle-fixes.test.ts, scripts/saved-data-facts.mjs and scripts/verify-local-codesign.mjs (real-path main check), docs/rebuild.md ("The hold", "Fixes the Mac must keep"), tests/app-switch.test.ts.

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no scripts/app-switch.sh.

## For the merge

Keep. Upstream has no equivalent.
