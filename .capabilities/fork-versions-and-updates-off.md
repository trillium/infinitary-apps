# Fork versions and builds that take no upstream updates

- Status: kept (compared with upstream main a5f3b9c006 and release v0.8.19 ac237236f)
- Commits: `84cfc881d` `8c330ad11` `a95e6a372` `86c2f4525` `1e4dfc412` `ad561c5df` `329504838` `5cb593bda` `b648b8c8d` `34fe4f833` `e82e24107` `bba004957` `87faa4553` `4b057fe56` `11e8f7a85` `72c08b655` `f192ade42` `0b4591c85` `5b51ad789`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A build made from the fork is named by the upstream version it stands on and its build time (builds-named-by-time.md) and fork releases are gated by a verify script; a release script writes, from a built bundle, the release on the fork, tagged with that version at its commit, and a publish script sends that release once through the app's forge tools (pushing a hotfix commit the fork lacks as a branch first, since the app's git endpoint refuses tag pushes), refuses a tag that names another commit, adding the iPhone alpha the phone job installed last; both scripts name the project's release stage in the release's title when the home's project map holds one (`scripts/fork_release-stage.ts`); a fork build takes no upstream updates, and as a home it sends every computer it adds or updates its own copy, never a published release's; the fork has its own electron-builder file. A rebuild script snapshots the profile, checks its config survives and puts back only lost settings. A second script installs a new build beside the running one, verifies it and switches between the two by renaming outside the app's process tree; its rollback goes back to the bundle the last switch replaced, also when that switch failed with the new build still live, and refuses when a newer switch was cut off before it recorded a result.

The switch script's test starts its stand-in agents and window as plain background processes, not through `nohup`, so it also passes inside a launchd daemon's session, where `nohup` exits 127 when launchd refuses its detach.

## Why

The fork's builds must not be replaced by upstream's updater, no computer a fork home adds or updates may get upstream's build, and a fork release must be traceable to the upstream version it is built on, so a build switched in to run can be looked up on the fork as a numbered release naming its commit.

## Where it lives

electron-builder.fork.yml, scripts/verify-fork-release.mjs, scripts/fork-release.mjs, scripts/fork-publish-release.mjs, scripts/fork_release-stage.ts, scripts/rebuild.sh, scripts/app-switch.sh, scripts/saved-data-facts.mjs, src/core/update, src/core/devices/publishedBuilds.ts (publishedBuildsFor) and its use in src/core/devices/homeDevices.ts, .github/workflows/release.yml, docs/rebuild.md, tests/app-switch.test.ts, tests/fork-release.test.ts, tests/fork-publish-release.test.ts

a02c8153b also carries a formatting change to tests/app-switch.test.ts; it is named in axi-http-commands.md, since a commit is named in one entry only.

## Checked against upstream

Upstream main a5f3b9c006 and v0.8.19 have no build stamped to take no updates. Upstream now changes the update code often; these commits touch it since the sync point: ee9e59014, e68bc2811, b0c4dc335, d16730443, 6e22b896a, 6f97284da, f4f5bad5e, 02db77c32, bfeb7de72, 44ee6ca1e, 202e491df, 4ff065a5c, 993450082, bfa628bf0 and dd828f870. Each route they add stays closed to a fork build, read from the code at that commit:

- The app's own update, with its AppImage, Homebrew and Windows routes that follow the home's version (993450082) and the Ubuntu and Fedora packages that update with one yes (bfeb7de72), stops at the stamp check in `createInstalledUpdateChecker` (updateChecker.ts), before any feed is read; electronHost.ts keeps the Mac driver from starting.
- The published builds a home sends another computer, the Windows zip included (44ee6ca1e), go through `publishedBuildsFor`, which answers none for a stamped build whatever the system. So a fork home updates no Windows PC: the fork makes no Windows build of its own to send.
- A joined Ubuntu or Fedora package computer (`packageSelfUpdate`, src/core/helper) does not read the stamp. It installs only its home's exact version, and a fork version is in no published feed, so it refuses.

Upstream's batch rebuild notes are a different feature that shares the word. Its release.yml changes (cf92de2a1, 4d28adedc, 9a9ad14e5, 39ee5548d, 86238d130, 7d0baf1fa) are CI lane changes.

## For the merge

Keep. Keep `publishedBuildsFor`'s stamp check and route any new published kind through it, and read each new update commit of upstream's for a route that starts before the stamp check in `createInstalledUpdateChecker`. In release.yml take upstream's lanes and keep the fork's version gate.
