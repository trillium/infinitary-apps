# Fork builds are signed with the owner's Apple team certificate

- Status: kept (compared with upstream main a5f3b9c006 and release v0.8.20 205dcebba)
- Commits: `16aa4b236` `d87d949b7`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

`electron-builder.fork.yml` signs with `scripts/sign-fork-mac.mjs`. Once `scripts/team-codesign.mjs install` has put an Apple-issued certificate of the fork owner's team in the dedicated signing keychain, a fork build is signed with it, so macOS files Keychain grants under `teamid:<team>`. Before that the hook signs with the local certificate as before. `verify-local-codesign.mjs --packaged` expects the team's requirement and `TeamIdentifier` once the certificate is installed.

## Why

A launcher signed by the local certificate is filed under its cdhash, which changed with Xcode 27.2, so Secrets on the fork's home Mac read as locked until someone approved the Keychain at that Mac.

## Where it lives

scripts/team-codesign.mjs, scripts/sign-fork-mac.mjs, scripts/sign-local-mac.mjs (signWithIdentity), scripts/local-codesign.mjs (three exports), scripts/mac-unit-tests.ts, scripts/verify-local-codesign.mjs, electron-builder.fork.yml, docs/local-code-signing.md, tests/team-codesign.test.ts, tests/fixtures/local-codesign/codesign.sh

## Checked against upstream

Upstream's release signing uses its own Developer ID team and no fork-owned team; it has no `team-codesign.mjs` or fork hook.

## For the merge

Keep. Through a conflict in sign-local-mac.mjs, keep upstream's body and `signWithIdentity` as the fork's hook calls it; in local-codesign.mjs keep the exports of `run`, `securityBin` and `opensslBin`; in verify-local-codesign.mjs keep the team requirement beside the local one. The other upstream files carry only additions, so a conflict keeps both sides: biome.json (one test-file exclusion), docs/alpha.md, docs/local-code-signing.md and docs/rebuild.md (wording about the fork hook; keep upstream's text and re-add the fork section "A fork signed by an Apple team"), docs/test-cohorts.md (one table row), scripts/mac-unit-tests.ts (one list entry), and tests/fixtures/local-codesign/codesign.sh and security.sh (extra stand-in branches switched on by `INFINITARY_FAKE_TEAM_*` and `INFINITARY_FAKE_VERIFY_FAIL_WHEN`). Everything else is in files the fork owns.
