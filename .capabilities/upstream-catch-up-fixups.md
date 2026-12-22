# Upstream catch-up and its fix-ups

- Status: partly superseded (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `a80307f93` `b48d541c4` `d5fe97407` `bcf640bd9` `3d776394a` `5c40db02c` `c8823ea9c` `7a1ae7dba` `4df69205f` `0098df562`
- Upstream change: `5722a7047` `9c0f2a891` `9194a0b66` `7062dd69e` `0819078be` `9598296b0`
- Absent from the tree: `servePlacedSessions` `src/core/tasks/taskCardOp.ts`
- Present in the tree: `src/core/placed/homePlacedCrew.ts` `src/core/tasks/taskCardClicks.ts` `src/core/pi/roomCutTurn.ts`

## What

a80307f93 is not a small fix-up: it is the fork's squashed catch-up of upstream's changes since the last merge, 2,597 files, and it already carries about 160 of upstream's changes since the sync point (5722a7047, 2481e9c4c, 045341690, cf92de2a1, 4d28adedc, 39ee5548d and 9a9ad14e5 among them). Git still reports 5eb7f2a92 as the merge base, but the fork's content stands well past it, so read "since the sync point" in the other entries with that in mind.
The rest are fix-ups the catch-ups needed: the IPC contract's type is named by its groups so it stays declarable (b48d541c4), imports are sorted (d5fe97407), one release-notes exclusion covers the catch-up (a399eaf52), and three moves of unchanged code keep files under the size warning line: the Claude backend start into src/core/claude/homeClaude.ts and the placed-session answers out of services.ts (bcf640bd9), the connectors section out of the Integrations tab (3d776394a), and the task card button reader out of the task service into taskCardOp.ts (5c40db02c). The last was also replaced: upstream 9c0f2a891 split taskService.ts and put that reader in taskCardClicks.ts, and a80307f93 deleted taskCardOp.ts and took upstream's file.

The fork also takes upstream's 9194a0b66 ahead of the merge that will bring it: the journey that signs in again to a GitHub Enterprise Copilot account reads its allowance from the stand-in in tests/e2e/copilotAllowance.ts, and a Copilot read of a journey that names no stand-in goes to a closed local port.

It takes upstream's 7062dd69e ahead of that merge too: in Google Chrome 159, a task browser page whose own markup holds a frame that tries to open another app comes back from the blank page under a policy that keeps the frame from asking again, so the page still takes clicks and typing.

It takes upstream's 0819078be ahead of that merge as well: the journey that signs a computer in to its subscriptions asks the app again when a busy main process loses the answer to its link recorder to a garbage collection. The fork wraps that journey file's file-picker stand-in in the same retry, which upstream's copy does not.

It takes upstream's 9598296b0 ahead of that merge as well: the load command's name lives in its own module, src/shared/loadCommand.ts, which load.ts re-exports, so the journey config no longer compiles the message catalog through scripts/heavy-run-place.ts.

## Why

Each was needed to bring upstream into the fork and keep its checks green.
GitHub's answer to that journey's made-up Enterprise sign-in changed from 401 to 422, so its row never offered Sign in, and the failure stopped the journeys after it.
Chrome 158 refused that frame's second ask by itself; Chrome 159 shows a new question that takes the page's input, and the engine's own test of it failed on the fork's main.
The lost answer failed the sign-in journey, and with it the checks of changes that never touched it.
A cold listing of the journey config compiled the 2 MB message catalog, so the first journey discovery case in tests/heavy-run-place.test.ts took 18 to 36 seconds on the fork's main against its 25-second limit, and timed out on two pull request checks.

## Where it lives

src/shared/ipc.ts, src/core/services.ts, src/core/claude/homeClaude.ts, src/renderer/src/settings/ConnectorsSection.tsx, src/core/tasks/taskCardClicks.ts, release-notes/changes/fork-upstream-catch-up.json

tests/e2e/copilotAllowance.ts, tests/e2e/copilot-sign-in.spec.ts, tests/e2e/quota-live-sensor.spec.ts, tests/e2e/launch.ts (`INFINITARY_COPILOT_USAGE_URL`), tests/e2e-launch.test.ts, release-notes/changes/copilot-journey-allowance-stand-in.json

src/main/host/chrome/chromePage.ts (`RETURN_POLICY`, `underPolicy`), src/main/host/chrome/chromeEngine.integration.test.ts, docs/task-browser.md ("A move to another app"), release-notes/changes/chrome-app-frame-page-keeps-input.json

tests/e2e/device-sign-ins.spec.ts (`recordOpens`, `opened`, the `showOpenDialog` stand-in), release-notes/changes/device-sign-ins-lost-open-record.json

src/shared/loadCommand.ts, src/shared/load.ts, scripts/heavy-run-place.ts, playwright.config.ts, release-notes/changes/journey-config-without-catalog.json

## Checked against upstream

Upstream's 5722a7047 split services.ts along its owners. Its replacement for the placed-session answers is src/core/placed/homePlacedCrew.ts (startHomePlacedCrew); the fork already has that file identical to upstream's, and no servePlacedSessions remains in src. (src/core/placed/homePlacedSessions.ts predates the sync point and is a different file.) The Claude backend start has no upstream counterpart. The task card button reader moved into upstream's taskCardClicks.ts (9c0f2a891, in both refs).
9194a0b66 is in upstream main beb5aad65 and in no release; the fork's copy changes the same lines.
7062dd69e is in upstream main d89de8d2b and release v0.8.19 ac237236f; the fork's copy changes the same lines.
0819078be is in upstream main d89de8d2b and release v0.8.18 3941e74d6; the fork's copy changes the same lines. Upstream's c19ac7460, in main and v0.8.19, then patched Playwright so no main-process answer is lost; the fork does not carry it yet.

## For the merge

c8823ea9c, the squash-landed merge of upstream 7fdd090c2, re-points the fork's card-diagram assertion in piResources.test.ts at the first mate's figures guide, where upstream moved the sentence, and counts the merged placement flag in the second-copies ledger. Drop both when upstream carries the diagram sentence itself. It also drops the fork's whole-file 15 s timeout in crewPrograms.test.ts, which upstream's per-test COMBINE_BUDGET replaces.

The placed-session half of bcf640bd9 and the task card reader move (5c40db02c) are already dropped, by a80307f93. Nothing else here is replaced: keep homeClaude.ts and the connectors section move, and re-check the size lines of services.ts and IntegrationsTab.tsx after the next merge.

The merge of upstream 7fdd090c2 took a5f147b70 as its base, because a80307f93 is a squash and git still names 5eb7f2a92 as the merge base, which makes hundreds of files conflict. The commit that recorded a5f147b70 as already carried changed no file; the merge after it resolved about 25 source files by keeping both sides and rebuilt every generated file with its script. The squash flattened both merges, so upstream-sync.md records the upstream commit the fork carries.

c8823ea9c also keeps five merged files under the 1,800-line warning line. It moves upstream's `roomCutTurn` and `ROOM_CUT_TEXT` from src/core/pi/session.ts into src/core/pi/roomCutTurn.ts (session.ts re-exports them), changes `connectorCardGate` in src/core/connector/cardGate.ts to take the task and its deliveries and read its own facts, and reflows upstream's comments in accountVault.ts, dispatcher.ts, cardActions.ts and migrations.ts. Behavior is unchanged. At the next upstream merge, take upstream's version of those comment and session lines, and drop roomCutTurn.ts if upstream splits session.ts itself.

9598296b0 is in upstream main a46cd095e and release v0.8.18 3941e74d6; the fork takes its files as they are, and its load.ts and heavy-run-place.ts keep their own lines around the moved name.

Take upstream's version of the lines 9194a0b66, 7062dd69e, 0819078be and 9598296b0 change: the fork's copies add nothing to them. Once the fork carries c19ac7460, drop the retry around the `showOpenDialog` stand-in, which upstream's copy lacks.
