# Upstream catch-up and its fix-ups

- Status: partly superseded (compared with upstream release v0.8.20 205dcebba, upstream main a5f3b9c006 and release v0.8.19 ac237236f)
- Commits: `a80307f93` `b48d541c4` `d5fe97407` `bcf640bd9` `3d776394a` `5c40db02c` `c8823ea9c` `7a1ae7dba` `4df69205f` `0098df562` `2f87af932` `df58ef9b0` `9b2540fd0` `81e4f3d80` `5ced011f1` `e16b85bf0` `f218cb65a` `13a3ea24b` `e71463d0d` `c68a5ab0c` `fac495471` `838cf3d3d` `4ce79c7d7` `805d9073c` `2a02f7e65` `84cb52df7` `aaef1ef5f`
- Upstream change: `5722a7047` `9c0f2a891` `9194a0b66` `7062dd69e` `0819078be` `42fea9674` `b63a2f111` `2a8c0616a` `70983ea0d` `511b88449` `9bbbc9bb1` `152aad591`
- Lifetime: temporary
- Remove when: Drop both when upstream carries the diagram sentence itself.
- Forwarded: no
- Absent from the tree: `servePlacedSessions` `src/core/tasks/taskCardOp.ts` `src/core/pi/roomCutTurn.ts` `src/core/storage/pluginKindMigration.ts` `src/renderer/src/settings/OwnComputerRow.tsx`
- Present in the tree: `src/core/placed/homePlacedCrew.ts` `src/core/tasks/taskCardClicks.ts`

## What

a80307f93 is not a small fix-up: it is the fork's squashed catch-up of upstream's changes since the last merge, 2,597 files, and it already carries about 160 of upstream's changes since the sync point (5722a7047, 2481e9c4c, 045341690, cf92de2a1, 4d28adedc, 39ee5548d and 9a9ad14e5 among them). Git still reports 5eb7f2a92 as the merge base, but the fork's content stands well past it, so read "since the sync point" in the other entries with that in mind.
The rest are fix-ups the catch-ups needed: the IPC contract's type is named by its groups so it stays declarable (b48d541c4), imports are sorted (d5fe97407), one release-notes exclusion covers the catch-up (a399eaf52), and three moves of unchanged code keep files under the size warning line: the Claude backend start into src/core/claude/homeClaude.ts and the placed-session answers out of services.ts (bcf640bd9), the connectors section out of the Integrations tab (3d776394a), and the task card button reader out of the task service into taskCardOp.ts (5c40db02c). The last was also replaced: upstream 9c0f2a891 split taskService.ts and put that reader in taskCardClicks.ts, and a80307f93 deleted taskCardOp.ts and took upstream's file.

The fork took upstream's 9194a0b66 ahead of the merge that brought it: the journey that signs in again to a GitHub Enterprise Copilot account reads its allowance from the stand-in in tests/e2e/copilotAllowance.ts, and a Copilot read of a journey that names no stand-in goes to a closed local port.

It took upstream's 7062dd69e ahead of that merge too: in Google Chrome 159, a task browser page whose own markup holds a frame that tries to open another app comes back from the blank page under a policy that keeps the frame from asking again, so the page still takes clicks and typing.

It took upstream's 0819078be ahead of that merge as well: the journey that signs a computer in to its subscriptions asks the app again when a busy main process loses the answer to its link recorder to a garbage collection. All three now come from upstream's own code.

It takes upstream's 42fea9674 ahead of the merge that brings it, the first to reach upstream main a66274774; the pending merge from upstream c6b49504a5 stops short of it. The shipped Claude list names Opus 5.6 and Sonnet 5.6, and Opus 5.5 and Sonnet 5.5 stay the high and medium starters, held back with upstream's reason in `HELD_BACK`.

It takes upstream's 2a8c0616a ahead of the merge that will bring it: one `pnpm check:changed` lane and `pnpm typecheck` ask the load line for 4096 MiB instead of 2048, and two lanes 5120 MiB instead of 4096.

The v0.8.20 take-in added Polish phone string files for upstream's new Polish language, generated before the fork dropped six Cursorless panel words, so they still held those words and the message check refused them; regenerating the two files deletes the six words.

## Why

Each was needed to bring upstream into the fork and keep its checks green.
GitHub's answer to that journey's made-up Enterprise sign-in changed from 401 to 422, so its row never offered Sign in, and the failure stopped the journeys after it.
Chrome 158 refused that frame's second ask by itself; Chrome 159 shows a new question that takes the page's input, and the engine's own test of it failed on the fork's main.
The lost answer failed the sign-in journey, and with it the checks of changes that never touched it.
Claude Code serves Opus 5.6 and Sonnet 5.6 as the newest Opus and Sonnet, so the live Claude model probe failed on the fork's main on a computer signed in to Claude, and the upstream merge then waiting was at an upstream commit from before the fix.
2a8c0616a answers another need: on the fork's Macs a one-lane check:changed of a few files measured 3.4 to 4 GiB against its 2048 MiB, most of it the typecheck, so the line could admit other runs into memory the check already used.

## Where it lives

src/shared/ipc.ts, src/core/services.ts, src/core/claude/homeClaude.ts, src/renderer/src/settings/ConnectorsSection.tsx, src/core/tasks/taskCardClicks.ts, release-notes/changes/fork-upstream-catch-up.json

tests/e2e/copilotAllowance.ts, tests/e2e/copilot-sign-in.spec.ts, tests/e2e/quota-live-sensor.spec.ts, tests/e2e/launch.ts (`INFINITARY_COPILOT_USAGE_URL`), tests/e2e-launch.test.ts, release-notes/changes/copilot-journey-allowance-stand-in.json

src/main/host/chrome/chromePage.ts (`RETURN_POLICY`, `underPolicy`), src/main/host/chrome/chromeEngine.integration.test.ts, docs/task-browser.md ("A move to another app"), release-notes/changes/chrome-app-frame-page-keeps-input.json

tests/e2e/device-sign-ins.spec.ts (`recordOpens`, `opened`, the `showOpenDialog` stand-in), release-notes/changes/device-sign-ins-lost-open-record.json

scripts/heavy-run-place.ts (`checkChangedNeeds`, `TYPECHECK_NEEDS`), tests/heavy-run-place.test.ts, tests/check-changed-lint-count.test.ts, docs/testing.md ("A local heavy run's place"), release-notes/changes/check-changed-measured-memory.json

android/app/src/main/res/values-pl/strings.xml, ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/Resources/pl.lproj/Localizable.strings, release-notes/changes/polish-phone-strings-regenerated.json

src/core/claude/claudeModels.ts, src/shared/modelSlots.ts (`HELD_BACK`), src/core/claude/claudeModelCatalog.test.ts, tests/e2e/model-lists.spec.ts, docs/claude-model-probe.md, docs/model-lists.md, release-notes/changes/claude-opus-sonnet-5-6-listed.json

## Checked against upstream

Upstream's 5722a7047 split services.ts along its owners. Its replacement for the placed-session answers is src/core/placed/homePlacedCrew.ts (startHomePlacedCrew); the fork already has that file identical to upstream's, and no servePlacedSessions remains in src. (src/core/placed/homePlacedSessions.ts predates the sync point and is a different file.) The Claude backend start has no upstream counterpart. The task card button reader moved into upstream's taskCardClicks.ts (9c0f2a891, in both refs).
9194a0b66, 7062dd69e and 0819078be are in upstream main a5f3b9c006, which the fork carries, so their files read as upstream's. Upstream's c19ac7460, carried too, patches Playwright so no main-process answer is lost, which the fork's own retry around a file-picker stand-in answered before.
42fea9674 is in upstream main a66274774, after the upstream commit the fork carries, so until a merge reaches a66274774 its lines are the fork's copy of upstream's; the fork's modelSlots.ts and docs/model-lists.md hold them beside fork-only lines.
The i18n-exempt line above `HELD_BACK` in modelSlots.ts is upstream's from b63a2f111, also after the carried commit, which 42fea9674's reasons need to pass the raw-words check; c6b49504a5 holds it. The fork takes that one line and not b63a2f111's Copilot holds.
2a8c0616a is in upstream main after v0.8.20 and in no release; the fork's copy changes the same lines.

## For the merge

c8823ea9c, the squash-landed merge of upstream 7fdd090c2, re-points the fork's card-diagram assertion in piResources.test.ts at the first mate's figures guide, where upstream moved the sentence, and counts the merged placement flag in the second-copies ledger. Drop both when upstream carries the diagram sentence itself. It also drops the fork's whole-file 15 s timeout in crewPrograms.test.ts, which upstream's per-test COMBINE_BUDGET replaces.

The placed-session half of bcf640bd9 and the task card reader move (5c40db02c) are already dropped, by a80307f93. Nothing else here is replaced: keep homeClaude.ts and the connectors section move, and re-check the size lines of services.ts and IntegrationsTab.tsx after the next merge.

The merge of upstream 7fdd090c2 took a5f147b70 as its base, because a80307f93 is a squash and git still names 5eb7f2a92 as the merge base, which makes hundreds of files conflict. The commit that recorded a5f147b70 as already carried changed no file; the merge after it resolved about 25 source files by keeping both sides and rebuilt every generated file with its script. The squash flattened both merges, so upstream-sync.md records the upstream commit the fork carries.

c8823ea9c also keeps four merged files under the 1,800-line warning line. It changes `connectorCardGate` in src/core/connector/cardGate.ts to take the task and its deliveries and read its own facts, and reflows upstream's comments in accountVault.ts, dispatcher.ts, cardActions.ts and migrations.ts. Behavior is unchanged. At the next upstream merge, take upstream's version of those comment lines. Upstream split session.ts itself: `cutShortTurn` and `ROOM_CUT_TEXT` are in its failedTurns.ts, so the fork's roomCutTurn.ts is gone.

Take upstream's version of the lines 9194a0b66, 7062dd69e, 0819078be, 42fea9674, b63a2f111 and 2a8c0616a change.

A merge that reaches upstream's 96f990a75 conflicts in src/core/claude/claudeModelCatalog.test.ts on its vitest import line, beside the two imports 42fea9674 added. The fork has no lines of its own in that file, so take upstream's file whole.

Before restoring something a merge drops, look for the upstream commit that removed it: a rule upstream wrote and then deleted is not a fork feature. The merge of a5f3b9c006 had first kept one and then took it out: upstream's own old rule that only Claude runs a crewmate outside Full access.

The fork's first mate tools weigh more than upstream's, so the window test in codingSession.roomCut.test.ts has 30 seconds, as its slow siblings do; on a busy CI runner its fill passed the default 5. That limit is the fork's only change there: upstream v0.8.23 rewrote the fill (`fillingUpdate` in tests/helpers/codexDialect.ts), and the fork's smaller message after a failed summary and its short exchanges before the first cut went with it, in codingSession.summaryFits.test.ts too, which is upstream's file again.

dispatcher.panelReads.test.ts points the app at an empty Claude folder. Upstream's version reads the computer's own sign-in, so it fails on a Mac that is signed in to Claude and passes in CI.

The window-opened case in firstmateAgent.delivery.test.ts answers the managed policy read that upstream's `app_change` now makes before a device line, as upstream's own first mate tests do.

In standby.test.ts upstream v0.8.23's 6d7b40f12 replaced the fork's two 18-second waits ("a full copy's files in packs" and the "in sync" wait of "a database copied over many turns"): every wait in the file lasts the test's own 30-second limit on the load clock, so the fork carries no wait of its own there. Take upstream's file.

c68a5ab0c carries upstream main's 70983ea0d, after v0.8.23, word for word ahead of the merge that brings it: the language sweep reads each screen only once it is at rest, so a card body that tells its card its height late no longer adds overflows to a reading. The Linux sweep of the rebuild met that race on the Polish story layout screen. The two files upstream's commit adds carry the fork_ prefix the fork's name check asks of a file upstream's release lacks: tests/browser/fork_language-sweep-rest.test.ts and docs/testing/fork_language-sweep.md hold upstream's tests/browser/language-sweep-rest.test.ts and docs/testing/language-sweep.md word for word. When the merge brings upstream's two files, delete the fork_ copies and point docs/testing.md's line back at docs/testing/language-sweep.md; take upstream's version of tests/browser/languageSweep.ts and release-notes/changes/language-sweep-at-rest.json too, keeping only the fork's message box marks in languageSweep.ts.

838cf3d3d carries the R2 split of upstream main's 511b88449, after v0.8.23, ahead of the merge that brings it: src/core/forge/providers/github/oneCard.bounded.test.ts checks each crewmate kind's kept writes in a case of its own. All four kinds in one case used 4.6 s of its 5 s limit on a hosted Linux runner in the rebuild's sweep, past the near-limit line (docs/testing/near-limit-tests.md). The rest of 511b88449's change to that file names the app's tools as commands, which the fork does not carry yet, so the file keeps upstream v0.8.23's `github_(read|write)` pattern. Take upstream's file when the merge brings 511b88449.

The fork takes upstream's 9bbbc9bb1, first released in v0.8.24, ahead of the merge that brings it: when a crewmate's turn on another computer ends while the home is closed, the words it ended on become its report and the task's outcome once the home is back. src/core/placed/placedSession.ts holds upstream's code under a one-line comment in place of its six lines, which keeps the file within the pathway check's 10 fork lines, and release-notes/changes/closing-words-home-restart.json is upstream's note. src/core/placed/fork_placedSession.closingWords.test.ts holds upstream's placedSession.closingWords.test.ts word for word, under the prefix the name check asks for. The case "hears a turn that ended while this Mac was closed" in src/core/placed/placedSignIns.test.ts, skipped since the rebuild on v0.8.23, runs again; it reaches this fix only when the home had taken the turn's start before it closed. When the merge brings 9bbbc9bb1, take upstream's version of placedSession.ts and of the note, and delete the fork_ copy. Upstream's commit also adds placedClosingWords.test.ts, which always reaches the fix over the real connection, and a page each in docs/helper and docs/test-cohorts; they come with the merge.

The fork takes two repairs of upstream main's 152aad591, after v0.8.25, ahead of the merge that brings it: both tests pass only in December 2026, so from January 1, 2027 they fail the checks of any fork change that runs them. The language sweep opens each seeded home's first screen on one fixed day in December: its ledger holds the top bar's December door, which no other month draws, so fact-labels and usage-cost-filters failed from January on. tests/browser/fork_firstScreenClock.ts holds upstream's lines word for word, called from one line of tests/browser/languageFirstScreen.ts, since in place they would take that file past the pathway check's 10 fork lines. The snippet case in src/core/storage/taskSearchWords.test.ts closes its task on a fixed day, as it asks for work closed before 2027; that file is upstream's word for word, as are the notes language-sweep-december-clock-test.json and task-search-snippet-date-test.json. When the merge brings 152aad591, take upstream's version of all four files, keep only the hats wait in languageFirstScreen.ts and delete the fork_ file. The commit's other repairs come with the merge.

Until v0.8.23 the fork's own tests sat in two of upstream's split-owner reader lists; upstream 2885e214a9 deleted that file (the unit-reach split links) and chooses unit tests from the files each test read, so the fork carries no copy of it: the rebuild on v0.8.23 had put the file back with nothing reading it, and the put-back check's change removed it (fork-put-back-check.md). The fork's cardService.snooze.test.ts is the 26th test to import tests/helpers/cardServiceHarness.ts, past `TWO_HOP_IMPORTER_CAP`, so a row in scripts/unit-reach-links.ts links every module the harness imports to the harness's tests. At each upstream merge, add upstream's new harness tests to that row, which no test checks.
tests/upstream-files.test.ts takes cardService.ts as its sample upstream file, not services.ts: a test naming services.ts in its text is a reader of it, and tests/unit-reach.test.ts expects every owner split out of services.ts to select the same readers.

src/core/orchestrator/captainWakes.ts carries an `// i18n-exempt` line before the answer retry wake's served answer line: upstream's raw-words check counts runs per file, and the fork's served words there took the count past upstream's base.

After the merge of upstream's v0.8.20, ten merged files passed 1,800 lines, which upstream's size check refuses for a growing file. In each the fork's own code moved into a fork file, and the upstream file keeps a one-line hook; no upstream code was split or moved. Each entry's For the merge names its file: axi-connector.md, axi-window-run.md, paced-automation.md, secrets-storage-states.md, phone-read-a-card-aloud.md, opencode-free-models.md, client-copy-and-diagram-layout.md, descriptive-task-keys.md, interaction-trail.md and cursorless-hats.md.

The merge of upstream's v0.8.20 had brought back nine messages upstream's v0.8.20 deleted as unused (the Share card's notes and pointing words, the website sign-ins heading and lead, two secret approval reaches and the phone's Ended card kind). No code read them, so they are gone from every catalog and from the fork's English-only list, and the phone's files are regenerated without them.

Fork main's OpenCode training gate came in after the merge of upstream's v0.8.20 and keeps only what upstream's v0.8.20 still has. The router's training and project gate reads no crew approval mode, which upstream removed. src/core/integrations/withheld.ts holds only the training refusal: upstream removed the first mate's withholding as dead. The map keeps no browser to integrations link, which upstream dropped because no import reaches it.
Under upstream's v0.8.20 a work computer whose home never listed its changes refuses every address, so the training test in src/core/helper/browsers.test.ts gives its computer an older home's empty list, as that file's other tests do. src/core/forge/homeForges.ts reads a project's license with forgeFor(repo) and no working copy folder: forgeFor reads the folder only when there is no project, and upstream's copies check refuses a direct read of it there. Upstream's v0.8.20 added Polish, so the phone's Polish files are regenerated for the changed OpenCode message.

The nightly merge of upstream's v0.8.20 had dropped two sections from each translated subscriptions page: OpenCode's free models and "Use when on a model". Both are back in all eleven languages, restamped against the English page.

## The v0.8.23 rebuild

The commits named above from the rebuild on upstream v0.8.23 carry what no one feature owns: the adaptations to upstream's new code, and the generated and translated files, as the rebuild on v0.8.22 did before it. `merge/rebuild-0.8.23.md` says what changed.

4ce79c7d7 puts back two fork lines the rebuild had lost in the iPhone app, which did not compile without them: the card pane's Read cards aloud setting (phone-read-a-card-aloud.md), and the ready check of the hat on a note's one button, which read the fork's old `footReady` where upstream v0.8.23 reads the card host's `cardReady` (cursorless-hats.md).
