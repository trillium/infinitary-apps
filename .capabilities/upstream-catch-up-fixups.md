# Upstream catch-up and its fix-ups

- Status: partly superseded (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `a80307f93` `b48d541c4` `d5fe97407` `bcf640bd9` `3d776394a` `5c40db02c` `c8823ea9c` `f9f4ca49b` `08eba8334` `99d59d0e3` `cc37152d5` `b7e6e14e8` `bd813b27b` `e4a45959f` `f0ff05393` `264020da1` `9dabefc1d` `314d80a44` `7abeaeb15` `01dfb7307`
- Upstream change: `5722a7047` `9c0f2a891` `9194a0b66`
- Absent from the tree: `servePlacedSessions` `src/core/tasks/taskCardOp.ts` `src/core/pi/roomCutTurn.ts`
- Present in the tree: `src/core/placed/homePlacedCrew.ts` `src/core/tasks/taskCardClicks.ts`

## What

a80307f93 is not a small fix-up: it is the fork's squashed catch-up of upstream's changes since the last merge, 2,597 files, and it already carries about 160 of upstream's changes since the sync point (5722a7047, 2481e9c4c, 045341690, cf92de2a1, 4d28adedc, 39ee5548d and 9a9ad14e5 among them). Git still reports 5eb7f2a92 as the merge base, but the fork's content stands well past it, so read "since the sync point" in the other entries with that in mind.
The rest are fix-ups the catch-ups needed: the IPC contract's type is named by its groups so it stays declarable (b48d541c4), imports are sorted (d5fe97407), one release-notes exclusion covers the catch-up (a399eaf52), and three moves of unchanged code keep files under the size warning line: the Claude backend start into src/core/claude/homeClaude.ts and the placed-session answers out of services.ts (bcf640bd9), the connectors section out of the Integrations tab (3d776394a), and the task card button reader out of the task service into taskCardOp.ts (5c40db02c). The last was also replaced: upstream 9c0f2a891 split taskService.ts and put that reader in taskCardClicks.ts, and a80307f93 deleted taskCardOp.ts and took upstream's file.

The fork also takes upstream's 9194a0b66 ahead of the merge that will bring it: the journey that signs in again to a GitHub Enterprise Copilot account reads its allowance from the stand-in in tests/e2e/copilotAllowance.ts, and a Copilot read of a journey that names no stand-in goes to a closed local port.

## Why

Each was needed to bring upstream into the fork and keep its checks green.
GitHub's answer to that journey's made-up Enterprise sign-in changed from 401 to 422, so its row never offered Sign in, and the failure stopped the journeys after it.

## Where it lives

src/shared/ipc.ts, src/core/services.ts, src/core/claude/homeClaude.ts, src/renderer/src/settings/ConnectorsSection.tsx, src/core/tasks/taskCardClicks.ts, release-notes/changes/fork-upstream-catch-up.json

tests/e2e/copilotAllowance.ts, tests/e2e/copilot-sign-in.spec.ts, tests/e2e/quota-live-sensor.spec.ts, tests/e2e/launch.ts (`INFINITARY_COPILOT_USAGE_URL`), tests/e2e-launch.test.ts, release-notes/changes/copilot-journey-allowance-stand-in.json

## Checked against upstream

Upstream's 5722a7047 split services.ts along its owners. Its replacement for the placed-session answers is src/core/placed/homePlacedCrew.ts (startHomePlacedCrew); the fork already has that file identical to upstream's, and no servePlacedSessions remains in src. (src/core/placed/homePlacedSessions.ts predates the sync point and is a different file.) The Claude backend start has no upstream counterpart. The task card button reader moved into upstream's taskCardClicks.ts (9c0f2a891, in both refs).
9194a0b66 is in upstream main beb5aad65 and in no release; the fork's copy changes the same lines.

## For the merge

c8823ea9c, the squash-landed merge of upstream 7fdd090c2, re-points the fork's card-diagram assertion in piResources.test.ts at the first mate's figures guide, where upstream moved the sentence, and counts the merged placement flag in the second-copies ledger. Drop both when upstream carries the diagram sentence itself. It also drops the fork's whole-file 15 s timeout in crewPrograms.test.ts, which upstream's per-test COMBINE_BUDGET replaces.

The placed-session half of bcf640bd9 and the task card reader move (5c40db02c) are already dropped, by a80307f93. Nothing else here is replaced: keep homeClaude.ts and the connectors section move, and re-check the size lines of services.ts and IntegrationsTab.tsx after the next merge.

The merge of upstream 7fdd090c2 took a5f147b70 as its base, because a80307f93 is a squash and git still names 5eb7f2a92 as the merge base, which makes hundreds of files conflict. The commit that recorded a5f147b70 as already carried changed no file; the merge after it resolved about 25 source files by keeping both sides and rebuilt every generated file with its script. The squash flattened both merges, so upstream-sync.md records the upstream commit the fork carries.

c8823ea9c also keeps five merged files under the 1,800-line warning line. It moves upstream's `roomCutTurn` and `ROOM_CUT_TEXT` from src/core/pi/session.ts into src/core/pi/roomCutTurn.ts (session.ts re-exports them), changes `connectorCardGate` in src/core/connector/cardGate.ts to take the task and its deliveries and read its own facts, and reflows upstream's comments in accountVault.ts, dispatcher.ts, cardActions.ts and migrations.ts. Behavior is unchanged.

The merge of upstream release v0.8.18 (3941e74d6) recorded 7fdd090c2 as already carried first, so only real conflicts remained: 133 files, every generated file among them rebuilt with its script. Upstream split session.ts itself (its failedTurns.ts holds `ROOM_CUT_TEXT` and `cutShortTurn`, which replaces `roomCutTurn`), so the merge took upstream's session.ts and dropped roomCutTurn.ts. Upstream also took crew approval out of routing (`approvalOnly`, `crewMode` and `placementCrewActionsWait` are gone); the merge kept the fork's Use when fields beside it. Beyond the conflicts, it adds the fork's fields to upstream's new stand-ins in three tests, places upstream's new Run in Terminal host op in the connector's consent table as a window-only button, re-pins the frame bridge and card authoring hashes to the merged text, and names in the second-copies ledger the four fork reads upstream's new store check counts. services.ts, session.ts, accountVault.ts and dispatcher.ts stay under the 1,800-line warning line.

Upstream v0.8.18 brings src/shared/work.ts to 1,798 lines and src/shared/actions.ts to 1,795, so f9f4ca49b keeps both at or under the warning line beside the fork's additions: the client copy work request and its page limit move into src/shared/workClientCopyRequests.ts, spread into `workRequests`; the placed spec's `clientCopy` field is one line; one upstream comment in work.ts above the `files` field is rewrapped; and account-prefer's request with an end moves into `preferRequest` in src/shared/accountUseWhenActions.ts. Behavior is unchanged. At the next upstream merge, take upstream's wrapping of that comment, and keep the fork's lines in those two files to the import, spread, field and `toRequest` lines they hold now. 08eba8334 re-types the crewmate stops paragraph test to upstream's shorter sentence after the fork's port sentence. 99d59d0e3 removes a second `var keys` line the merge kept in the frame bridge script (src/shared/plugins/frameScript.ts), which replaced the eight-field defaults with the older four-field object, and re-pins the bridge hash and the phone hosts. With upstream's own splits, accountVault.ts, dispatcher.ts and cardActions.ts sit well under the warning line, so cc37152d5 takes upstream's comment wording back in all three; migrations.ts already matches upstream. The merge moved the fork's rule that every pushed reading of a setup-token account is read again from the home's `recordClaudeRateLimit` in src/core/quota/homeQuota.ts into upstream's shared `pushedWords` reader in src/core/accounts/ownAccounts.ts, so b7e6e14e8 gives upstream's new stand-in vault in pushedWords.test.ts the setup-token list, answering that its accounts are not setup-token files. Three tests new in upstream v0.8.18 mock `utilityQos`, which the fork's shared unit projects refuse, so bd813b27b lists them in vitest.config.ts's `isolatedUnit`. Upstream removed the Update now command (`updates.now`), so e4a45959f drops it from window run's `STATE_CHANGES` in src/shared/windowRun.ts, its tests and docs/axi-commands.md and docs/keyboard.md. Upstream's tests/settings-place-coverage.test.ts asks every Settings row for a place, so f0ff05393 gives the fork's `task-key-names`, `claude-token-folder` and `web-view` rows theirs in src/shared/settingsPlaces.ts. 264020da1 fixes a race in upstream's `flattenLongLinks` (src/shared/plugins/frameLinkScript.ts): it ran while the frame still parsed, and a long link removed mid-parse lost the words the parser wrote after the pause, which failed upstream's issue #699 test on a slower runner; it now waits for the parsed body, with a browser case that makes the parser pause inside the link, the bridge hash re-pinned and the phone hosts regenerated. Drop that guard and its case when upstream's `flattenLongLinks` waits for the parsed body itself. Bringing fork main's Recommendation tool onto upstream v0.8.18 passes the task to both of upstream's `prepare` calls in src/core/orchestrator/taskMoves.ts, so 9dabefc1d names `planMove`'s route once and keeps that file at 1,800 lines; behavior is unchanged. The same coverage test asks a place of fork main's `recommendation-tool` row in Subscriptions, so 314d80a44 adds it after `claude-token-folder`. Bringing fork main's screens for connected programs onto upstream v0.8.18 grows ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/ReadOnlySession.swift past the warning line, so 7abeaeb15 moves the phone's screens wiring into ReadOnlySession+Screens.swift beside the dial and move-reach extensions, leaving ReadOnlySession.swift at 1,799 lines; behavior is unchanged. At the next upstream merge, keep the fork's screens lines in that file to the stored state, the one-line calls and the hello change. Bringing fork main's Simple work only fact onto upstream v0.8.18 adds its import and spread to src/shared/actions.ts, 1,801 lines, so 01dfb7307 moves account-prefer's optional end schema into `preferEndSchema` in src/shared/accountUseWhenActions.ts beside `preferRequest`, leaving actions.ts at 1,800 lines; behavior is unchanged.

Bringing fork main's later commits onto upstream v0.8.18 adapts three of them to upstream's shape. The routing fix's router.levels.test.ts (263613ee9) drops the crew approval mode upstream removed, so its pinned-model case keeps the Codex model off the task's ladder (placed at low) instead of out by the mode. The setup-token mint's end (cc3557aef) reaches `attachSignIns` from src/core/accounts/homeAccountUpkeep.ts, where upstream's split of services.ts moved that call. Upstream's new src/core/antigravity/antigravityPrompts.ts reads `modelChoiceOf` from src/core/acp/acpReading.ts, the shared ACP client's place (660edac1e). Behavior is unchanged. Where Snooze's migration sits is in card-snooze.md.

The fork also takes upstream's 9194a0b66 ahead of the merge that will bring it: the journey that signs in again to a GitHub Enterprise Copilot account reads its allowance from the stand-in in tests/e2e/copilotAllowance.ts, and a Copilot read of a journey that names no stand-in goes to a closed local port.

## Why

Each was needed to bring upstream into the fork and keep its checks green.
GitHub's answer to that journey's made-up Enterprise sign-in changed from 401 to 422, so its row never offered Sign in, and the failure stopped the journeys after it.

## Where it lives

src/shared/ipc.ts, src/core/services.ts, src/core/claude/homeClaude.ts, src/renderer/src/settings/ConnectorsSection.tsx, src/core/tasks/taskCardClicks.ts, release-notes/changes/fork-upstream-catch-up.json

tests/e2e/copilotAllowance.ts, tests/e2e/copilot-sign-in.spec.ts, tests/e2e/quota-live-sensor.spec.ts, tests/e2e/launch.ts (`INFINITARY_COPILOT_USAGE_URL`), tests/e2e-launch.test.ts, release-notes/changes/copilot-journey-allowance-stand-in.json

## Checked against upstream

Upstream's 5722a7047 split services.ts along its owners. Its replacement for the placed-session answers is src/core/placed/homePlacedCrew.ts (startHomePlacedCrew); the fork already has that file identical to upstream's, and no servePlacedSessions remains in src. (src/core/placed/homePlacedSessions.ts predates the sync point and is a different file.) The Claude backend start has no upstream counterpart. The task card button reader moved into upstream's taskCardClicks.ts (9c0f2a891, in both refs).
9194a0b66 is in upstream main beb5aad65 and in no release; the fork's copy changes the same lines.

## For the merge

c8823ea9c, the squash-landed merge of upstream 7fdd090c2, re-points the fork's card-diagram assertion in piResources.test.ts at the first mate's figures guide, where upstream moved the sentence, and counts the merged placement flag in the second-copies ledger. Drop both when upstream carries the diagram sentence itself. It also drops the fork's whole-file 15 s timeout in crewPrograms.test.ts, which upstream's per-test COMBINE_BUDGET replaces.

The placed-session half of bcf640bd9 and the task card reader move (5c40db02c) are already dropped, by a80307f93. Nothing else here is replaced: keep homeClaude.ts and the connectors section move, and re-check the size lines of services.ts and IntegrationsTab.tsx after the next merge.

The merge of upstream 7fdd090c2 took a5f147b70 as its base, because a80307f93 is a squash and git still names 5eb7f2a92 as the merge base, which makes hundreds of files conflict. The commit that recorded a5f147b70 as already carried changed no file; the merge after it resolved about 25 source files by keeping both sides and rebuilt every generated file with its script. The squash flattened both merges, so upstream-sync.md records the upstream commit the fork carries.

c8823ea9c also keeps five merged files under the 1,800-line warning line. It moves upstream's `roomCutTurn` and `ROOM_CUT_TEXT` from src/core/pi/session.ts into src/core/pi/roomCutTurn.ts (session.ts re-exports them), changes `connectorCardGate` in src/core/connector/cardGate.ts to take the task and its deliveries and read its own facts, and reflows upstream's comments in accountVault.ts, dispatcher.ts, cardActions.ts and migrations.ts. Behavior is unchanged. At the next upstream merge, take upstream's version of those comment and session lines, and drop roomCutTurn.ts if upstream splits session.ts itself.

Take upstream's version of the lines 9194a0b66 changes: the fork's copy adds nothing to them.
