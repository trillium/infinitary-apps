# The phone presses a computer's Update it

- Status: kept (compared with upstream main 736d425cd and release v0.8.18 3941e74d6)
- Commits: `9b772c663`
- Upstream change: none
- Present in the tree: `src/shared/contract-changes/update-computer.md` `tests/e2e/phone-update-card.spec.ts`

## What

A computer's update card carries the host operation `update-computer` on Update it, Update now and Match, in place of an open effect on Devices, whenever the home updates that computer over its connection (`updatesOverConnection`); a computer that needs Remote Login, an install there, a command or a package keeps the open effect. The argument is the computer's id, with `now:` in front for Update now (`updateComputerArg`, `parseUpdateComputerArg`). The press runs `DeviceUpdateNudge.clicked` through `HostOps` (`setUpdateComputer`, wired in homeDevices.ts), the same update the app runs by itself; a Match press is the yes to run this Mac's source (`allowSource`). A refused update brings the card back with the refusal (`UPDATE_REFUSED_HEAD`), a press whose save was let go brings it back offering Update now, and one that needs a password, a host confirmation or an update address brings it back saying to finish it on the computer where the home lives (`askedHere`, `devicesUpdateAskedHere`). The operation answers an open on the computer's Devices row, so a Mac window still lands there. `HOST_OP_PLACE` marks it a window operation, so a connected program's grant never presses it. A Mac view whose hello does not list `update-computer` gets the old open-the-Devices-tab buttons (`readsUpdateComputer`, `updateComputerAsOpen`; contract change `update-computer`).

## Why

The card's buttons were open effects on the Mac's Devices tab, which the phone leaves to the Mac (`PhoneSwipeDecision.onMac`), so a computer could not be updated from the phone or any view without that tab.

## Where it lives

src/shared (deviceUpdateNudge.ts, hostOps.ts, contract-changes/update-computer.md, deviceUpdateNudge.test.ts), src/core/devices (deviceUpdateNudge.ts, homeDevices.ts), src/core/orchestrator/hostOps.ts, src/core/connection (taskAllow.ts, connection.ts), src/core/connector/grants.ts (`HOST_OP_PLACE`), every language's devices.json (`devicesUpdateAskedHere`), docs/devices.md ("From any view"), the regenerated contract.json and phone files, the tests deviceUpdateNudge.test.ts, computerUpdateLimit.test.ts, computers.test.ts, packageKeptCopy.test.ts, updateSaveLimit.test.ts and taskAllow.test.ts, tests/browser/letGoCard.ts, tests/helpers (letGoCardTrace.ts, computerUpdateWorld.ts), the iPhone's PhoneSwipeToDecideTests.swift, and tests/e2e/phone-update-card.spec.ts, which reaches the card through the fork's web view (web-view.md)

## Checked against upstream

Upstream main 736d425cd and v0.8.18 have no `update-computer` host operation, `updatesOverConnection`, `setUpdateComputer`, `askedHere` or `UPDATE_REFUSED_HEAD`; their update card's buttons are only open effects on Devices, and their phone treats every open effect as the Mac's. Upstream's commits since the recorded sync point in the same files do other work, but several meet these lines: 202e491df (an update waits at most two minutes for running work, then stops it) removes Update now, the let-go save and their words, cards and tests, including tests/browser/letGoCard.ts and tests/helpers/letGoCardTrace.ts; e44728c15 (Run in Terminal on a step's card) adds `TERMINAL_STEP_OP` at the end of `HOST_OPS` and its setter where this commit adds `setUpdateComputer`; 055f135ea rewords the device label beside the source facts this commit extends. taskAllow.ts has no upstream commit since the sync point.

## For the merge

Keep, rebuilt on 202e491df's removal of Update now: take upstream's labels and drop the `letGo` facts, paragraphs and Update now button, the let-go re-raise and the `now:` argument, while keeping `askedHere`, `updatesOverConnection`, the `update-computer` effect with its open fallback, and `clicked`, `run` and `allowSource`. Accept upstream's deletion of letGoCard.ts and letGoCardTrace.ts, take its rewritten Update now tests, and drop the fork's let-go test cases. In `HOST_OPS` keep upstream's `TERMINAL_STEP_OP` and then the fork's operations, give `HOST_OP_PLACE` a `TERMINAL_STEP_OP` key, and keep upstream's terminal-step setter beside `setUpdateComputer`. Trim Update now from docs/devices.md's "From any view". Regenerate contract.json and the phone files with their scripts rather than merging them.
