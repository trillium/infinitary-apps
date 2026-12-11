# Set up a Mac over ssh with one script

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `0fd7fee49` `e75b38c99` `c1146f3cd` `6c00d0529` `f503b3227`
- Upstream change: none

## What

scripts/setup-remote.sh sets up another Mac over ssh with one script.

## Why

A new computer should join the crew without hand-installing each piece.

## Where it lives

scripts/setup-remote.sh, docs/setup-remote.md, tests/setup-remote.test.ts

## Checked against upstream

Upstream's SSH work (docs/devices.md, Add a Mac by its SSH address) is in the app and predates the sync point; no upstream script does the fork's setup.

## For the merge

Keep.
