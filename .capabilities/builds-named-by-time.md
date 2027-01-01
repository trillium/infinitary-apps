# A build is named by its upstream version and the time it was built, and lists what landed in it

- Status: kept (compared with upstream main d89de8d2b and release v0.8.19 ac237236f)
- Commits: `4fd6a8b0d` `ca63b0248` `5b16564ee`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `.capabilities/contents.mjs` `src/shared/buildContents.ts` `src/main/buildContents.ts` `src/renderer/src/settings/BuildContentsRow.tsx` `src/shared/contract-changes/build-contents.md` `src/shared/contract-changes/required-build-names.md` `src/main/fork_aboutVersion.ts` `src/core/storage/fork_aboutBuildVersion.ts` `src/renderer/src/settings/fork_AboutBuildVersionRow.tsx` `src/shared/fork_pushes.ts` `src/shared/contract-changes/about-build-version.md`

## What

A fork build is named `X.Y.Z+YYYYMMDD.HHMM`: the upstream version it stands on, then the date and 24-hour time of the computer that built it, with no counter and no commit. `compareSemver` orders two builds of one upstream version by that stamp, ranks a stamped build above the bare number it stands on and above every older `X.Y.Z-fork.N` build, and reads the old names as before. The hotfix script, the fleet script, the release resolver and the release gate name, sort and refuse builds by the same rule. The release notes read a tag that carries a stamp, the update files accept the `+` in a file name, and a required action can wait for a computer to run a stamped build; a window from before that reads such a step's version without its stamp. The docs site's What's new pages write the stamp's `+` as a dash in a release's address, since the site builder drops a plus sign.

Each build carries what it adds to upstream: `.capabilities/contents.mjs` reads the titles, kinds and landing days of the release notes whose commits this ledger keeps, plus any on the branch not named yet, and `scripts/generate-self-source.mjs` writes them as `contents` in the bundle's `self-map.json`. Settings → General lists them under Version, newest first, three until Show more. The row's switch (`buildContents` in the look, the `build-contents` settings row written only while off) is on by default, as the fork ships each feature asked for, and the first mate can read and turn it.

About Infinitary in the Mac app menu shows the same full name. macOS reads the panel from the bundle's two version fields, which hold only the upstream number, so the window tells it the running build's version (`src/main/fork_aboutVersion.ts`). Settings → General → This build's version in About (`about-build-version`, its own settings row) is on by default; off, the panel shows the bundle's number again.

## Why

Builds numbered fork.1, fork.2 and so on did not say which was newer across upstream versions, nor which of the fork's features a build held. About showed the upstream number twice, so it did not say which fork build was open.

## Where it lives

src/shared/semver.ts, scripts/app-hotfix.sh, scripts/app-switch.sh, scripts/fleet-upgrade.sh, scripts/resolve-release.sh, scripts/verify-fork-release.mjs, scripts/generate-self-source.mjs, .capabilities/contents.mjs, src/shared/buildContents.ts, src/main/buildContents.ts (`inf:app:build-contents`), src/renderer/src/settings/BuildContentsRow.tsx, src/shared/preferences.ts, src/core/storage/settingsStore.ts, src/shared/appearanceActions.ts and src/shared/contract-changes/build-contents.md (`buildContents`), scripts/release-notes.ts (`tags`), scripts/docs-site-whats-new.ts (`releaseSlug`), scripts/release-storage.mjs (`parsePointer`), src/core/update/releaseBuilds.ts, src/core/update/releaseFeeds.ts and src/core/update/updateChannels.ts (file names), src/shared/requiredActions.ts and src/core/connection/cardCompatibility.ts (`minVersion`, `REQUIRED_BUILD_NAMES`), src/main/fork_aboutVersion.ts (About, called from `openMainWindow` in src/main/mainWindow.ts), src/core/storage/fork_aboutBuildVersion.ts, src/core/dispatcher/fork_handlers.ts, src/shared/fork_pushes.ts, src/shared/channels/fork_settings.ts, src/shared/fork_aboutBuildVersionActions.ts and src/renderer/src/settings/fork_AboutBuildVersionRow.tsx (its switch), docs/alpha.md ("Fork versions"), docs/saved-data-compatibility.md ("What's in this build"), docs/docs-site.md ("Generated pages"), docs-site settings.md ("What's in this build"), tests/docs-site-pages.test.ts, semver.test.ts, requiredActionBuild.test.ts, .capabilities/test/contents.test.mjs, tests/browser/build-contents-row.test.tsx and tests/e2e/build-contents.spec.ts

## Checked against upstream

Upstream main d89de8d2b names its builds by `X.Y.Z` and `X.Y.Z-alpha.N` alone and lists no changes of a build apart from its release notes, which name upstream's releases.

## For the merge

Keep. Upstream's own edits to `compareSemver` must keep the stamp branch, which runs only when both cores and prereleases are equal.

The `build-contents` row has its place in `src/shared/settingsPlaces.ts` (General), drawn only in a build that carries a contents list (`drawnOn: "contents"`, read by `useBuildContents` in `BuildContentsRow.tsx`), so Find a setting leaves it out of a run from source; keep both through any merge that moves the row.

Keep the `followAboutVersion` line in `openMainWindow`; if upstream sets About's words itself, with `setAboutPanelOptions` or About fields in the bundle, the fork's call must run after it. `src/shared/ipc.ts` spreads `forkPushes` into `pushContract`, which holds the card button words push too.
