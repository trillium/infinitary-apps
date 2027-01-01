# A crew host holds conversations while the app is stopped

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/crewHost/fork_crewHost.ts` `src/core/crewHost/fork_crewHosts.ts` `src/core/crewHost/fork_heldSessions.ts` `src/core/crewHost/fork_hostedTasks.ts` `src/core/crewHost/fork_hostLink.ts` `src/core/crewHost/fork_hostJob.ts` `src/core/storage/fork_plainWrites.ts` `src/main/fork_besideWork.ts` `src/main/fork_crewHost.ts` `src/main/fork_crewHosts.ts` `src/main/fork_startCore.ts` `tests/helpers/fork_crewHostWorld.ts` `tests/e2e/fork_crew-host.spec.ts` `docs/helper/fork_crew-host.md`

## What

`<app> work crew-host <folder>` is the app's own program in a mode that holds conversations beside the app, as a launchd job of its own started from its build's own folder. Stopping or replacing the app leaves it running and its turns going; the app that returns reads every event it is owed once and answers the calls that waited. It reuses what a computer that runs work speaks (`SessionHost`, `PlacedTasks`, `PlacedSession`, `PlacedRequests`, `PlacedLedger`) over a loopback door with no pairing. Each start of the app says a run number, and a host answers only the highest it has heard. A host that holds nothing ends by itself.

It is built in parts. This one holds scripted conversations only, with no model behind them, in a development run that sets `INFINITARY_CREW_HOST=1`; an installed app never reads the setting, so no build holds real crew in it.

## Why

A new build of the app stops the running one, and every crewmate's turn with it. This is the third part of the plan for upgrades that do not stop the crew: later parts run the home's real crew in the host and start a new build beside it.

## Where it lives

src/core/crewHost/ (the host, its folder, link, job and task holder, and the app's side of them), src/core/storage/fork_plainWrites.ts, src/main/fork_besideWork.ts, fork_crewHost.ts, fork_crewHosts.ts, fork_hostBuild.ts and fork_startCore.ts, docs/helper/fork_crew-host.md with its pointers in docs/helper.md and docs/run.md, and docs/architecture.md (sections 14 and 17). Small hooks in upstream files:

- src/core/helper/sessionHost.ts: one field, `letGo`, gives a task at rest up.
- src/core/helper/outboxWriter.ts: `plain`, which a host passes so the outbox waits for no drive sync.
- src/core/storage/awayFile.ts: `plainIn` around the handle it opens, which does the same for the app's ledger of a hosted task.
- src/main/index.ts: one branch for both `work` starts that are no work mode.
- src/main/coreCode.ts: `startCore` comes from fork_startCore.ts, which follows the hosts after the core starts.

## Checked against upstream

Upstream v0.8.23 6808758448 runs the home's crew in the app's own process and has no process beside it that holds a conversation.

## For the merge

Keep. If upstream changes `SessionHost`'s held tasks, its outbox thread's `workerData`, `AwayFile.openAway` or how `src/main/index.ts` starts a run's helper, carry the hook into the new shape. `PlacedSession`, `PlacedRequests`, `loadPlaced` and `PlacedTasks` are called from the fork's files with no hook, so a change to what they are given shows as a type error there. Upstream's `placed/sessionCrossing.ts`, `bootRecovery.ts`, `claude/claudeStoreLease.ts` and `storage/taskRecords.ts` are where the next part will meet upstream's changes; this one edits none of them.
