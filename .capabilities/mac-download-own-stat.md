# A Mac's download is counted with the Mac's own stat

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `851e85da6`
- Upstream change: none

## What

The download instructions a Mac runs when it is updated over the connection or added with the command read the received bytes with `/usr/bin/stat`, as they already call `/usr/bin/curl`, shasum and ditto. A test case in src/core/devices/computerUpdate.test.ts puts a GNU-style stat first on the search path.

## Why

GNU coreutils' stat, first on some Macs' search path, reads `-f` as the file system's status, so the count failed and every download fell back to a send from this Mac.

## Where it lives

src/core/devices/remoteDownload.ts (`MAC_DOWNLOAD`), src/core/devices/computerUpdate.test.ts, docs/devices.md

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 still call a bare `stat -f %z` in `MAC_DOWNLOAD`.

## For the merge

Keep until upstream calls the Mac's own stat itself; then take upstream's line. Bringing it onto upstream v0.8.18 conflicted in docs/devices.md's test list: the merge kept upstream's wording and added the GNU coreutils clause to the "On a Mac it also holds" line.
