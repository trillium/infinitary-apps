# The iPhone alpha rebuilds and reinstalls itself after a merge

- Status: kept (compared with upstream main c24fdfca9 and release v0.8.20 205dcebba)
- Commits: `899aa5aa4` `5f75056c7` `02118d1e7` `9938f6f4c`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/phone-alpha.ts` `tests/phone-alpha.test.ts` `docs/ios.md`

## What

`scripts/phone-alpha.ts` runs as a launchd job in the login session of a Mac the owner's iPhone is paired with. Every five minutes it brings its own checkout to the fork's main and, when a merge changed the phone app, builds the alpha (phone-alpha-variant.md), signs it with that Mac's Apple development identity and installs it over the alpha on the phone. Before each build it writes the phone's generated files, which git does not hold since upstream v0.8.23, and a change to those files alone makes a build due. Merges share a build, at most one an hour; one build runs at a time; a phone out of reach gets its build when it answers; the newest three builds are kept for going back; the name under the alpha's icon carries the build's month, day, hour and minute; `.switch/phone-install.json` in the Mac's Infinitary app folder records which alpha is on the phone. It builds nothing while a desktop build is signing, and takes the desktop's signing keychain off the keychain search list when a killed desktop build left it there, because Xcode could sign with that keychain's certificate, which the phone's profiles do not name. `docs/ios.md` ("The alpha rebuilds itself after a merge") holds the rules and the commands that start, stop and ask it.

## Why

The fork's owner wants each merge that changes the phone app on their phone without a click. Upstream's phone app reaches testers through TestFlight, which the fork's alpha does not use. This is a repo rule for the fork's own Mac and phone, not an app change.

## Where it lives

scripts/phone-alpha.ts, scripts/local-codesign.d.mts, tests/phone-alpha.test.ts, scripts/mac-unit-tests.ts (one row), docs/ios.md ("The alpha rebuilds itself after a merge"), docs/test-cohorts.md (one row).

## Checked against upstream

Upstream main c24fdfca9 and v0.8.20 have no script that installs the phone app on a device: `scripts/release-phone.sh` archives for TestFlight.

## For the merge

Keep. Upstream has no equivalent. The build settings follow `scripts/release-phone.sh` and `scripts/build-phone-tailscale.sh`: an upstream change to how either links the Tailscale library changes the same settings here. The job also imports four functions of `scripts/local-codesign.mjs` and does not start without them. Upstream exports `dropLocalKeychainFromSearchList`, `localCodesignPaths` and `parseKeychainSearchList`; the export of `securityBin` is the fork's own, so a merge that takes upstream's file puts it back (fork-signs-with-apple-team.md). An upstream rename of one is followed in scripts/phone-alpha.ts and scripts/local-codesign.d.mts. The job writes the phone's generated files with the commands of upstream's `.github/actions/phone-files` and reads what was written from `node scripts/phone-files.ts --list`: an upstream change to how a phone build writes them, or to that list, is followed in `phoneFiles` in scripts/phone-alpha.ts.
