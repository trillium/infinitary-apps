# A Mac's copy folder is made with the Mac's own mktemp

- Status: kept (compared with upstream main 736d425cd and release v0.8.18 3941e74d6)
- Commits: `c20354b11`
- Upstream change: none

## What

The setup and update instructions a Mac runs over SSH make their temporary folder with `/usr/bin/mktemp -d -t firstmate` (`MAC_TEMP_FOLDER`), as they already call `/usr/bin/stat`, curl, shasum and ditto. Two cases in src/core/devices/remoteLoginDownload.test.ts add and update a Mac over a real SSH session with a GNU-style mktemp first on its search path.

## Why

GNU coreutils' mktemp, first on the search path of a Mac set up with nix-darwin or Homebrew's gnubin, reads `-t firstmate` as a template with too few X's and refuses it, so such a Mac could not be added by its address or updated over SSH.

## Where it lives

src/core/devices/remoteDownload.ts (`MAC_TEMP_FOLDER`, `MAC_DOWNLOAD_UPDATE`), src/core/devices/farSystems.ts, src/core/devices/remoteLoginDownload.test.ts, docs/devices.md and release-notes/changes/mac-address-own-mktemp.json

## Checked against upstream

Upstream main 736d425cd and v0.8.18 still run a bare `mktemp -d -t firstmate` in `MAC_DOWNLOAD_UPDATE`.

## For the merge

Keep until upstream calls the Mac's own mktemp itself. The merge onto v0.8.18 kept the two cases beside upstream's new connection-cut case in remoteLoginDownload.test.ts, and the fixture's options hold both `connections` and `searchPath`.
