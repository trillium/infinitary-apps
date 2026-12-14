# A Mac's download is counted with the Mac's own stat

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `851e85da6` `0401e0f46` `49871dd35`
- Upstream change: none
- Present in the tree: `src/core/devices/macDownloadOwnStat.test.ts`

## What

The download instructions a Mac runs when it is updated over the connection or added with the command read the received bytes with `/usr/bin/stat`, as they already call `/usr/bin/curl`, shasum and ditto. A Mac-only case in src/core/devices/macDownloadOwnStat.test.ts puts a GNU-style stat first on the search path and checks the download is still counted and kept.

## Why

GNU coreutils' stat, first on some Macs' search path, reads `-f` as the file system's status, so the count failed and every download fell back to a send from this Mac.

## Where it lives

src/core/devices/remoteDownload.ts (`MAC_DOWNLOAD`), src/core/devices/macDownloadOwnStat.test.ts, its rows in scripts/mac-unit-tests.ts (the Mac lane), scripts/affected-probes.ts (the probes that work on another Mac) and scripts/unit-reach.ts, its exclusion in biome.json's unit-cohort override, docs/devices.md and docs/test-cohorts.md

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 still call a bare `stat -f %z` in `MAC_DOWNLOAD`.

## For the merge

Keep until upstream calls the Mac's own stat itself; then take upstream's line and drop the test file, its Mac lane, probe and reach rows, its exclusion and its two docs lines. Fork main added the case to computerUpdate.test.ts, which upstream v0.8.18 fills to 1,798 lines, so bringing it onto v0.8.18 moved the case into its own file (0401e0f46): computerUpdate.test.ts is upstream's own again, and docs/devices.md names the new file in its own line under upstream's wording. The new file sits beside computerUpdate.test.ts on the Mac lane and probe lists (49871dd35), so the case runs where it ran before.
