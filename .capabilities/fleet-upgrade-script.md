# One script upgrades the fork build on every Mac of the fleet

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `6cd161646` `87ea33d9a`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/fleet-upgrade.sh` `docs/rebuild.md` `tests/fleet-upgrade.test.ts`

## What

`scripts/fleet-upgrade.sh --all` (or one Mac named by Tailscale short name, tailnet name or IP) brings every online Mac of the same Tailscale user that runs a fork build to the newest fork version, or to the one `--version` names. It reads each Mac's live `self-map.json`, then on each Mac that is behind it makes the target commit a git worktree of that Mac's checkout, builds with `electron-builder.fork.yml` and the Mac's own signing identity, and runs `app-switch.sh install` then `switch`, so the old bundle stays. It prints one line per machine (version before, version after, result), skips a Mac already on the target, reports an unreachable or failed one and goes on, and asks nothing. A Mac without Go takes a built Tailscale helper from a Mac that has one.

## Why

The fork's Macs ran different builds, and each one signs with its own local identity, so a built bundle cannot be copied between them. This is a repo rule for the fork's own Macs, not an app change.

## Where it lives

scripts/fleet-upgrade.sh, docs/rebuild.md ("Upgrading the whole fleet"), tests/fleet-upgrade.test.ts

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no scripts/app-switch.sh or scripts/fleet-upgrade.sh.

## For the merge

Keep. Upstream has no equivalent.
