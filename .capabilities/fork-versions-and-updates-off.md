# Fork versions and builds that take no upstream updates

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `84cfc881d` `8c330ad11` `a95e6a372` `86c2f4525` `1e4dfc412` `ad561c5df` `329504838` `5cb593bda` `b648b8c8d` `34fe4f833` `e82e24107` `bba004957` `87faa4553` `4b057fe56` `11e8f7a85`
- Upstream change: none

## What

A build made from the fork is named by the upstream version it stands on and its build time (builds-named-by-time.md) and fork releases are gated by a verify script; a fork build takes no upstream updates, and as a home it sends every computer it adds or updates its own copy, never a published release's; the fork has its own electron-builder file. A rebuild script snapshots the profile, checks its config survives and puts back only lost settings. A second script installs a new build beside the running one, verifies it and switches between the two by renaming outside the app's process tree; its rollback goes back to the bundle the last switch replaced, also when that switch failed with the new build still live, and refuses when a newer switch was cut off before it recorded a result.

The switch script's test starts its stand-in agents and window as plain background processes, not through `nohup`, so it also passes inside a launchd daemon's session, where `nohup` exits 127 when launchd refuses its detach.

## Why

The fork's builds must not be replaced by upstream's updater, no computer a fork home adds or updates may get upstream's build, and a fork release must be traceable to the upstream version it is built on.

## Where it lives

electron-builder.fork.yml, scripts/verify-fork-release.mjs, scripts/rebuild.sh, scripts/app-switch.sh, scripts/saved-data-facts.mjs, src/core/update, src/core/devices/publishedBuilds.ts (publishedBuildsFor) and its use in src/core/devices/homeDevices.ts, .github/workflows/release.yml, docs/rebuild.md, tests/app-switch.test.ts

a02c8153b also carries a formatting change to tests/app-switch.test.ts; it is named in axi-http-commands.md, since a commit is named in one entry only.

## Checked against upstream

Upstream has no commit touching src/core/update or scripts/rebuild.sh since the sync point; its release.yml changes (cf92de2a1, 4d28adedc, 9a9ad14e5, 39ee5548d, 86238d130, 7d0baf1fa) are CI lane changes. Upstream's batch rebuild notes are a different feature that shares the word.

## For the merge

Keep. Upstream main since the recorded sync point adds a Windows zip to the published builds (`PublishedWant` gains `windows`); keep `publishedBuildsFor`'s stamp check and route any new published kind through it. The fork's squashed catch-up a80307f93 already carries release.yml changes cf92de2a1, 4d28adedc, 39ee5548d and 9a9ad14e5 (their added lines are present). Still outstanding are 86238d130 (3 of 6 added release.yml lines present) and 7d0baf1fa (none present); take them at the merge and keep the fork's version gate.
