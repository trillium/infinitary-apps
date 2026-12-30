# A nightly script brings the home to fork main's newest build

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `6029769ed` `f5877fea1` `35016e644`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/fork-home-install.sh` `scripts/fork-build-chain.sh` `scripts/fork_release-stage.ts` `docs/rebuild.md` `tests/fork-home-install.test.ts` `AGENTS.md`

## What

`scripts/fork-home-install.sh` reads the running bundle's source commit from its `self-map.json`, fetches fork main and compares: when the running commit already holds main it prints one line and exits, building nothing. When main is newer it asks `app-switch.sh facts` about the saved data (a change stops it until `--accept-data-change`; a refusal or an unreadable fact stops it for good), builds main in a temporary worktree with `electron-builder.fork.yml` and the fork's sign hook, runs `scripts/verify-fork-release.mjs artifact`, installs the bundle beside the running one with `app-switch.sh install` (which runs `codesign --verify --deep --strict`) and starts `app-switch.sh switch --detach --wait-idle --wait-hold`. The switch keeps the old bundle in the side folder, leaves the run agent's plist and its environment keys alone, restarts the agents and puts the old bundle back when the new one does not answer; the next run prints how that switch ended and, after one that answered, deletes the side-folder builds older than the one it replaced (the backup, newer builds and bundles a kept fix names stay). The first mate runs it as a recurring job on the home after the nightly upstream merge, at 2:00 AM with its switch waiting for the hold's end at 6:30 AM (`docs/rebuild.md`, "The nightly home install"), and the app's own update then carries each build to the work computers. `--branch` may name a pinned release tag such as `pre-merge-2026-12-27`: it is switched to only when it descends from the running commit, and an older tag, or one on another line of history, is built, installed beside (saved-data gate skipped, named by the upstream version in the tag's own `ios/Infinitary/UpstreamRelease.xcconfig`) and never switched to, so cutting an older release cannot move the home back; the script prints the `fork-publish-release.mjs` and `app-switch.sh switch` lines for it. The release the publish step sends names the project's release stage in its title when the home's project map holds one (`scripts/fork_release-stage.ts`).

## Why

The computers ran different versions because two were installed by hand past a home held on a Not yet. Installing each fork build on the home first lets the app's update send it to the rest. This is a repo rule and a job for the fork's own Macs, not an app change.

## Where it lives

scripts/fork-home-install.sh, scripts/fork-build-chain.sh (shared with app-hotfix.sh), docs/rebuild.md ("The nightly home install"), tests/fork-home-install.test.ts, AGENTS.md (one line under the Signing rule).

## Checked against upstream

Upstream v0.8.20 205dcebba has no scripts/app-switch.sh, scripts/app-hotfix.sh or scripts/fleet-upgrade.sh, and builds no fork-signed bundle.

## For the merge

Keep. Upstream has no equivalent.
