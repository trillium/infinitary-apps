# The phone presses a computer's Update it

- Status: kept (compared with upstream main 736d425cd and release v0.8.18 3941e74d6)
- Commits: `9b772c663`
- Upstream change: none
- Present in the tree: `src/shared/contract-changes/update-computer.md` `tests/e2e/phone-update-card.spec.ts`

## What

A computer's update card carries the host operation `update-computer` on Update it and Match, in place of an open effect on Devices, whenever the home updates that computer over its connection (`updatesOverConnection`); a computer that needs Remote Login, an install there, a command or a package keeps the open effect. The argument is the computer's id. The press runs `DeviceUpdateNudge.clicked` through `HostOps` (`setUpdateComputer`, wired in homeDevices.ts), the same update the app runs by itself plus the package route a Devices press asks; a Match press is the yes to run this Mac's source (`allowSource`). A refused update brings the card back with the refusal (`UPDATE_REFUSED_HEAD`), still pressable from any view, and one that needs a password, a host confirmation or an update address brings it back saying to finish it on the computer where the home lives (`askedHere`, `devicesUpdateAskedHere`). The operation answers an open on the computer's Devices row, so a Mac window still lands there. `HOST_OP_PLACE` marks it a window operation, so a connected program's grant never presses it. A Mac view whose hello does not list `update-computer` gets the old open-the-Devices-tab buttons (`readsUpdateComputer`, `updateComputerAsOpen`; contract change `update-computer`).

## Why

The card's buttons were open effects on the Mac's Devices tab, which the phone leaves to the Mac (`PhoneSwipeDecision.onMac`), so a computer could not be updated from the phone or any view without that tab.

## Where it lives

src/shared (deviceUpdateNudge.ts, hostOps.ts, contract-changes/update-computer.md, deviceUpdateNudge.test.ts), src/core/devices (deviceUpdateNudge.ts, homeDevices.ts), src/core/orchestrator/hostOps.ts and hostOps.test.ts, src/core/connection (taskAllow.ts, connection.ts), src/core/connector/grants.ts (`HOST_OP_PLACE`), every language's devices.json (`devicesUpdateAskedHere`), docs/devices.md ("From any view"), release-notes/changes/phone-presses-update-it.json, the regenerated contract.json and phone files, the tests deviceUpdateNudge.test.ts, computerUpdateLimit.test.ts, computers.test.ts, packageKeptCopy.test.ts and taskAllow.test.ts, tests/helpers/computerUpdateWorld.ts, the iPhone's PhoneSwipeToDecideTests.swift, and tests/e2e/phone-update-card.spec.ts, which reaches the card through the fork's web view (web-view.md)

## Checked against upstream

Upstream main 736d425cd and v0.8.18 have no `update-computer` host operation, `updatesOverConnection`, `setUpdateComputer`, `askedHere` or `UPDATE_REFUSED_HEAD`; their update card's buttons are only open effects on Devices, and their phone treats every open effect as the Mac's. Upstream's commits since the recorded sync point in the same files do other work, but several meet these lines: 202e491df (an update waits at most two minutes for running work, then stops it) removes Update now, the let-go save and their words, cards and tests, including tests/browser/letGoCard.ts and tests/helpers/letGoCardTrace.ts; e44728c15 (Run in Terminal on a step's card) adds `TERMINAL_STEP_OP` at the end of `HOST_OPS` and its setter where this commit adds `setUpdateComputer`; 055f135ea rewords the device label beside the source facts this commit extends. taskAllow.ts has no upstream commit since the sync point.

## For the merge

Keep. Fork main built it beside Update now, which upstream v0.8.18 removed (202e491df), so on v0.8.18 that form is gone: the operation's argument is the computer's id alone (no `now:` prefix, `updateComputerArg` or `parseUpdateComputerArg`), `clicked` takes no `now`, the let-go re-raise and its test cases are gone, and upstream's deletion of tests/browser/letGoCard.ts and tests/helpers/letGoCardTrace.ts stands. The press is tested in src/core/orchestrator/hostOps.test.ts beside the other host operations, since upstream removed updateSaveLimit.test.ts. `HOST_OPS` holds upstream's `TERMINAL_STEP_OP` and then the fork's operations, `HOST_OP_PLACE` has a `TERMINAL_STEP_OP` key, and upstream's terminal-step setter sits beside `setUpdateComputer`. Through a later conflict in src/shared/hostOps.ts or grants.ts, keep both; regenerate the phone hosts and docs/contract.json with their scripts.
