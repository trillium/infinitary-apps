# A computer's Update it and Match from any view

- Status: kept (compared with upstream main 736d425cd and release v0.8.18 3941e74d6)
- Commits: `9b772c663`
- Upstream change: none
- Present in the tree: `src/shared/contract-changes/update-computer.md` `tests/e2e/phone-update-card.spec.ts`

## What

The update card's Update it, for a computer the home updates over its connection, and the source card's Match carry the host op `update-computer`, whose argument is the computer's id, so the iPhone, the iPad, Android and a browser's web view press them as any host op. The home runs the update it runs by itself, plus the package route a Devices press asks (`DeviceUpdateNudge.clicked`); Match is the yes to run the home's source there. A refusal raises the card again with what refused it, still pressable from any view; a question only the home answers (a password, a changed host, an update address) raises it as the open-Devices form, saying where it is answered (`askedHere`, `devicesUpdateAskedHere`). A Mac view whose hello lacks the change gets the old open effects (`readsUpdateComputer`), and the op is the captain's own window button in the connector's consent table (`HOST_OP_PLACE`).

## Why

The captain wants to update another computer from the phone, without walking to the Mac's Devices page.

## Where it lives

src/shared/deviceUpdateNudge.ts (`updatesOverConnection`, `askedHere`), src/core/devices/deviceUpdateNudge.ts (`clicked`), src/core/orchestrator/hostOps.ts (`setUpdateComputer`), src/shared/hostOps.ts, src/core/connector/grants.ts, src/core/connection/taskAllow.ts and connection.ts, src/core/devices/homeDevices.ts, src/shared/contract-changes/update-computer.md, docs/devices.md ("From any view"), the catalog's `devicesUpdateAskedHere`, tests/e2e/phone-update-card.spec.ts, PhoneSwipeToDecideTests.swift and release-notes/changes/phone-presses-update-it.json

## Checked against upstream

Upstream main 736d425cd and v0.8.18 have no `update-computer` op: their update card's buttons open Devices on the Mac, and `DeviceUpdateNudge` has no `clicked`.

## For the merge

Keep. Fork main built it beside Update now, which upstream v0.8.18 removed, so bringing it onto v0.8.18 left that form out: the op's argument is the computer's id alone (no `now:` prefix, `updateComputerArg` or `parseUpdateComputerArg`), `clicked` takes no `now`, and the cases for a click whose save was let go are gone. The host op's press is tested in src/core/orchestrator/hostOps.test.ts beside the other host operations, since upstream's updateSaveLimit.test.ts no longer covers Update now. Through a conflict in src/shared/hostOps.ts or grants.ts, keep both upstream's ops and `update-computer`; regenerate the phone hosts and docs/contract.json with their scripts.
