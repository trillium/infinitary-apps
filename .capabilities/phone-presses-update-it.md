# The phone presses a computer's Update it

- Status: partly superseded (compared with upstream main a5f3b9c006 and release v0.8.19 ac237236f)
- Commits: `9b772c663` `aa2146345`
- Upstream change: `202e491df`
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Absent from the tree: `tests/browser/letGoCard.ts` `tests/helpers/letGoCardTrace.ts`
- Present in the tree: `src/shared/contract-changes/update-computer.md` `tests/e2e/phone-update-card.spec.ts`

## What

A computer's update card carries the host operation `update-computer` on Update it and Match, in place of an open effect on Devices, whenever the home updates that computer over its connection (`updatesOverConnection`); a computer that needs Remote Login, an install there, a command or a package keeps the open effect. The argument is the computer's id; a card saved while the fork still offered Update now has `now:` in front of it, which `updateComputerOf` drops, so its press updates as Update it does. The press runs `DeviceUpdateNudge.clicked` through `HostOps` (`setUpdateComputer`, wired in homeDevices.ts), the same update the app runs by itself; a Match press is the yes to run this Mac's source (`allowSource`). A refused update brings the card back with the refusal (`UPDATE_REFUSED_HEAD`), and one that needs a password, a host confirmation or an update address brings it back saying to finish it on the computer where the home lives (`askedHere`, `devicesUpdateAskedHere`). The operation answers an open on the computer's Devices row, so a Mac window still lands there. `HOST_OP_PLACE` marks it a window operation, so a connected program's grant never presses it. A Mac view whose hello does not list `update-computer` gets the old open-the-Devices-tab buttons (`readsUpdateComputer`, `updateComputerAsOpen`; contract change `update-computer`).

## Why

The card's buttons were open effects on the Mac's Devices tab, which the phone leaves to the Mac (`PhoneSwipeDecision.onMac`), so a computer could not be updated from the phone or any view without that tab.

## Where it lives

src/shared (deviceUpdateNudge.ts, hostOps.ts, contract-changes/update-computer.md, deviceUpdateNudge.test.ts), src/core/devices (deviceUpdateNudge.ts, homeDevices.ts), src/core/orchestrator/hostOps.ts, src/core/connection (taskAllow.ts, connection.ts), src/core/connector/grants.ts (`HOST_OP_PLACE`), every language's devices.json (`devicesUpdateAskedHere`), docs/devices.md ("From any view"), the regenerated contract.json and phone files, the tests deviceUpdateNudge.test.ts, computerUpdateLimit.test.ts, computers.test.ts, packageKeptCopy.test.ts, updateSaveLimit.test.ts and taskAllow.test.ts, tests/helpers/computerUpdateWorld.ts, the iPhone's PhoneSwipeToDecideTests.swift, and tests/e2e/phone-update-card.spec.ts, which reaches the card through the fork's web view (web-view.md)

## Checked against upstream

Upstream main a5f3b9c006 and v0.8.19 have no `update-computer` host operation, `updatesOverConnection`, `setUpdateComputer`, `askedHere` or `UPDATE_REFUSED_HEAD`; their update card's buttons are only open effects on Devices, and their phone treats every open effect as the Mac's.
Upstream's 202e491df (an update waits at most two minutes for running work, then stops it) replaces Update now and the let-go card: the update cuts what still runs at its limit and its task carries on after, so no update is let go and nothing needs a second press. The fork takes that whole: its let-go facts, paragraphs, words, cards, test helpers and browser tests are gone, and an update the app starts by itself is cut at the limit as a pressed one is.
Upstream's other commits in the same files do other work: e44728c15 (Run in Terminal on a step's card) adds `TERMINAL_STEP_OP` at the end of `HOST_OPS` and its setter where this commit adds `setUpdateComputer`, and 055f135ea rewords the device label beside the source facts this commit extends.

## For the merge

Keep the `update-computer` effect with its open fallback, beside `askedHere`, `updatesOverConnection`, `clicked`, `run` and `allowSource`. Restore nothing of Update now or the let-go card, and take upstream's version of the update's limit in computerConnectionUpdates.ts, computerWorkSaves.ts, computers.ts, saveThere.ts and packageOverConnection.ts. Keep `updateComputerOf`'s `now:` reading while a card saved before that change may still be open. In `HOST_OPS` keep upstream's `TERMINAL_STEP_OP` and then the fork's operations, give `HOST_OP_PLACE` a `TERMINAL_STEP_OP` key, and keep upstream's terminal-step setter beside `setUpdateComputer`. Regenerate contract.json and the phone files with their scripts rather than merging them.
