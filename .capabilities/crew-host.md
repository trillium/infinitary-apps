# A crew host holds the Claude crew's conversations while the app is stopped

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: `0a37f7359`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/crewHost/fork_crewHost.ts` `src/core/crewHost/fork_crewHosts.ts` `src/core/crewHost/fork_heldSessions.ts` `src/core/crewHost/fork_hostedTasks.ts` `src/core/crewHost/fork_hostLink.ts` `src/core/crewHost/fork_hostJob.ts` `src/core/crewHost/fork_homeCrew.ts` `src/core/crewHost/fork_hostedCrew.ts` `src/core/crewHost/fork_crewWork.ts` `src/core/crewHost/fork_hostAsks.ts` `src/core/crewHost/fork_hostGit.ts` `src/core/crewHost/fork_hostPrograms.ts` `src/core/crewHost/fork_answeredOnce.ts` `src/core/crewHost/fork_hostBrowsers.ts` `src/core/crewHost/fork_hostBrowsers.integration.test.ts` `src/core/claude/fork_sharedStores.ts` `src/core/axi/fork_countedTime.ts` `src/main/host/fork_keptProfile.ts` `src/core/storage/fork_plainWrites.ts` `src/main/fork_besideWork.ts` `src/main/fork_crewHost.ts` `src/main/fork_crewHosts.ts` `src/main/fork_startCore.ts` `tests/helpers/fork_crewHostWorld.ts` `tests/helpers/fork_otherStoreProcess.ts` `tests/e2e/fork_crewHosts.ts` `tests/e2e/fork_crew-host.spec.ts` `tests/e2e/fork_crew-host-claude.spec.ts` `tests/e2e/scenarios/fork_replacedApp.ts` `docs/helper/fork_crew-host.md` `src/core/usageReport/fork_heldSessionTelemetry.test.ts` `src/core/crewHost/fork_hostPrograms.test.ts`

## What

`<app> work crew-host <folder>` is the app's own program in a mode that holds conversations beside the app, as a launchd job of its own started from its build's own folder. Stopping or replacing the app leaves it running and its turns going; the app that returns reads every event it is owed once and answers the calls that waited. It reuses what a computer that runs work speaks (`SessionHost`, `PlacedTasks`, `PlacedSession`, `PlacedRequests`, `PlacedLedger`) over a loopback door with no pairing. Each start of the app says a run number, and a host answers only the highest it has heard. A host that holds nothing ends by itself.

It is built in parts. In a development run that sets `INFINITARY_CREW_HOST=1`, each Claude crewmate of the home opens in a host, with its shell, background jobs, task browser, command channel and git endpoint, and stays a crewmate of the home in everything a person or a model reads. The app keeps the record, the accounts, the load line, the panel tools and the sign-ins where projects live, and the host asks it for them under a call id. Limits that bound an app that does not answer stand still while none is there, and the Claude store's guard over its refresh token is a file each process marks. An installed app never reads the setting, so no build a person runs starts a host.

## Why

A new build of the app stops the running one, and every crewmate's turn with it. These are the third and fourth parts of the plan for upgrades that do not stop the crew: later parts hold the rest of the crew and start a new build beside the hosts.

## Where it lives

src/core/crewHost/ (the host, its folder, link, job and task holder, and the app's side of them), src/core/storage/fork_plainWrites.ts, src/main/fork_besideWork.ts, fork_crewHost.ts, fork_crewHosts.ts, fork_hostBuild.ts and fork_startCore.ts, docs/helper/fork_crew-host.md with its pointers in docs/helper.md and docs/run.md, and docs/architecture.md (sections 14 and 17). Small hooks in upstream files:

- src/core/helper/sessionHost.ts: `letGo` gives a task at rest up, `stopSafely` stops a turn where nothing is lost, `tellCutJobs` tells the jobs a gone host was running.
- src/core/session/conversationRules.ts: `JobEnds.recover` takes one owner.
- src/core/helper/sessionHostOptions.ts and sessionHostOpen.ts: `beside`, what a host serves in place of a work computer's own (the tools the app runs, the home's folders, stamp and instructions, the counted time).
- src/core/helper/browsers.ts: `beside`, the counted time and the relay its channel has and where the captain picks a page's file; `letGo`, which keeps the task's page; `tellChanged`, which tells a fact that reads otherwise again.
- src/core/browser/taskBrowsers.ts: `letGo`, one task's part of `closeAll`. browser/homeTaskBrowsers.ts: `lend` around the window's file picker.
- src/core/placed/placedBrowsers.ts: `besideHosts` around its options, `beside` where this computer's words or window are meant, and `openPage`.
- src/core/helper/homeActionGate.ts: the gate's wait in counted time.
- src/core/helper/outboxWriter.ts: `plain`, which a host passes so the outbox waits for no drive sync.
- src/core/storage/awayFile.ts: `plainIn` around the handle it opens, which does the same for the app's ledger of a hosted task.
- src/core/axi/channel.ts: bounds in counted time, and `relay` and `relayed`, which answer a hosted shell's load, feedback and share commands on the app's channel. names.ts, crewCommandTool.ts and every launcher in resources/axi-bin read `INFINITARY_AXI_MAX_TIME`.
- src/core/claude/claudeStoreLease.ts: `shareStores`, which adds the other processes' marks to each of its answers, and `clientLeaseAcross`, which models/clientLists.ts asks in place of `tryClientLease`.
- src/core/forge/gitEndpoint/gitEndpoint.ts and openGitRoute.ts: `onCreated`, which tells of a branch a push created.
- src/core/services.ts, placed/homePlacedCrew.ts, session/homeSessionFactories.ts and homeProjectGit.ts: `lend` around what the hosts are answered with, and the factories `HomeCrew` stands in front of.
- src/core/session/session.ts and usageReport/orgTelemetry.ts: `onceHeard`, by which the organization's telemetry listens to a held session only after the crew heard that its turn runs.
- src/core/placed/processRoots.ts: `protectOwn` keeps a host's process from the disk brake.
- src/core/storage/taskRecords.ts, tasks/taskService.ts, orchestrator/homeInbox.ts, unaskedStopNotice.ts, crewSupervisor.ts, crewSessionPlacement.ts, crewSessions.ts, crewToolHooks.ts, crewTurns.ts, crewWatch.ts, crewUpdates.ts, crewFacts.ts, crewRuntime.ts, modelReroutes.ts, computerMoves.ts and useOnHold.ts: each asks `fork_hostedCrew.ts` where it read `deviceId` or this computer's own id for "held outside this process".
- src/core/tasks/taskLeftovers.ts and integrations/livePlaces.ts: `host/` is the app's own, and holds words from outside.
- src/main/host/taskBrowser.ts: the kept profiles come from fork_keptProfile.ts.
- src/main/index.ts: one branch for both `work` starts that are no work mode.
- src/main/coreCode.ts: `startCore` comes from fork_startCore.ts, which starts the hosts' side before the core.
- tests/e2e/launch.ts: `crewHostEverywhere`, which a run with `INFINITARY_E2E_CREW_HOST=1` opens every launch's crew in hosts with. tests/e2e/taskBrowser.ts: `onPage` reads a page in the host that draws it. tests/e2e/task-browser-booking.spec.ts: `endCrewHosts` where the journey loses its browser. tests/e2e/serviceManagerStandIn.ts: `everySwitch`.

## Checked against upstream

Upstream v0.8.23 6808758448 runs the home's crew in the app's own process and has no process beside it that holds a conversation.

## For the merge

Keep. If upstream changes `SessionHost`'s held tasks, its outbox thread's `workerData`, `AwayFile.openAway` or how `src/main/index.ts` starts a run's helper, carry the hook into the new shape. The launchers in resources/axi-bin are identical copies, so an upstream edit of them needs the two `--max-time` lines again. `PlacedOpens`, `PlacedSession`, `PlacedRequests`, `loadPlaced` and `PlacedTasks` are called from the fork's files with no hook, so a change to what they are given shows as a type error there. A new reader of `deviceId` or `LOCAL_MACHINE_ID` that means "held outside this process" needs `heldBeside` beside it; `claude/claudeStoreLease.ts` and `storage/taskRecords.ts` are where a missed one costs most.
