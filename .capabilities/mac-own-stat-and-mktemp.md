# A Mac whose search path finds GNU coreutils first is added and updated with the Mac's own stat and mktemp

- Status: kept (compared with upstream main 736d425cd and release v0.8.18 3941e74d6)
- Commits: `851e85da6` `c20354b11` `0401e0f46` `49871dd35`
- Upstream change: none
- Present in the tree: `src/core/devices/macDownloadOwnStat.test.ts`

## What

The shell instructions this computer sends to another Mac call the Mac's own `/usr/bin/stat` and `/usr/bin/mktemp`, as they already call `/usr/bin/curl`, shasum and ditto. The download's byte count (`count()` in `MAC_DOWNLOAD`) reads the file's size with `/usr/bin/stat -f %z`. The private folder a copy unpacks in comes from `MAC_TEMP_FOLDER` (`/usr/bin/mktemp -d -t firstmate`), used by the setup bootstrap's folders (`MAC_BOOTSTRAP_FOLDERS`), the sent update's `bundle` and `zip` forms in `MACOS.update`, and `MAC_DOWNLOAD_UPDATE`. A Mac whose search path finds GNU coreutils first (nix-darwin, or Homebrew's gnubin) is then added by its address, updated over SSH and counts its own download like any other Mac.

## Why

GNU coreutils' stat reads `-f` as the file system's status, so the count failed and every download fell back to a sent copy; GNU's mktemp reads `-t firstmate` as a template with too few X's and refuses it, so adding or updating such a Mac failed outright.

## Where it lives

src/core/devices/remoteDownload.ts (`MAC_DOWNLOAD`, `MAC_TEMP_FOLDER`, `MAC_DOWNLOAD_UPDATE`), src/core/devices/farSystems.ts (`MAC_BOOTSTRAP_FOLDERS`, `MACOS.update`), docs/devices.md, and the tests in src/core/devices/macDownloadOwnStat.test.ts (a GNU-style stat first on the search path, a Mac-only case on the Mac lane in scripts/mac-unit-tests.ts, with its probe and reach rows in scripts/affected-probes.ts and scripts/unit-reach.ts and its exclusion in biome.json's unit-cohort override) and src/core/devices/remoteLoginDownload.test.ts (adding and updating a Mac over a real SSH session with a GNU-style mktemp first)

## Checked against upstream

Upstream main 736d425cd and v0.8.18 still call a bare `stat -f %z` in remoteDownload.ts and a bare `mktemp -d -t firstmate` in remoteDownload.ts and farSystems.ts, and have no `MAC_TEMP_FOLDER`. Upstream's commits since the recorded sync point in the same files are 207227dc9 (a Remote Login update's `bundle` form reads its copy whole into `$T/.firstmate.tgz` before unpacking, in farSystems.ts and remoteLoginDownload.test.ts), 2eab7c12e (splits computerUpdate.test.ts, moving the download cases into computerUpdateDownload.test.ts, and edits docs/devices.md's test list) and dd828f870 (adds administrator-policy cases to computerUpdate.test.ts); none changes which stat or mktemp runs.

## For the merge

Keep until upstream calls the Mac's own stat and mktemp itself; then take upstream's lines and drop the tests, the Mac lane, probe and reach rows, the exclusion and the docs lines. In farSystems.ts's `MACOS.update.bundle`, the `MAC_TEMP_FOLDER` line sits before 207227dc9's whole-copy lines. The GNU stat case lives in its own file, src/core/devices/macDownloadOwnStat.test.ts (`0401e0f46`), since upstream v0.8.18 fills computerUpdate.test.ts to its size limit; it sits beside computerUpdate.test.ts on the Mac lane and probe lists (`49871dd35`), and docs/devices.md names it in its own line. The two GNU mktemp cases stay in remoteLoginDownload.test.ts beside upstream's connection-cut case, and its fixture's options hold both `connections` and `searchPath`.
