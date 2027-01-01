# The app switch rehearses a build's data change on a copy before it stops anything

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/fork_data-rehearsal.sh` `src/main/fork_rehearseData.ts` `src/main/fork_rehearseData.test.ts` `tests/helpers/fork_dataRehearsalCases.ts` `tests/helpers/fork_appSwitchWorld.ts`

## What

Before the fork's script that switches a Mac between two installed builds stops the window or an agent, the build being switched to opens and migrates a private copy of the record with its own code. `scripts/fork_data-rehearsal.sh` copies the database with its write-ahead log, the knowledge collection and the format marker into a scratch folder in the switch's run folder, as clones, taking a copy again when a database's own file was written during it; starts the bundle's program as `status --fork-rehearse-data <copy>`; and removes the folder. That start, `src/main/fork_rehearseData.ts`, runs the saved-data check, the database's open with every pending migration and the knowledge collection's open, and prints one JSON line with each store's newest migration before and after, or the step that failed. It builds no service and takes no lock, and opens only a folder that holds the script's mark and nothing but a record's files. A build that cannot open or migrate the copy, gives no answer or does not end in time ends the switch refused with nothing stopped, and `result.json` carries the reason and the time the rehearsal took. A bundle built before the rehearsal existed is never started and is switched to as before.

## Why

A build that could not open the record was found out only after the switch had stopped every agent and started it: it did not answer, the switch went back, and every turn had been cut for nothing. The rehearsal is step 2 of the plan to upgrade without stopping agents, where the hand-over needs to know a build can take the data before the running one lets go. This is a repo rule for the fork's own Macs, not an app change.

## Where it lives

scripts/fork_data-rehearsal.sh, scripts/app-switch.sh (rehearse_data, `--rehearse-timeout`, `dataRehearsal` in the result), src/main/fork_rehearseData.ts, src/main/runStatus.ts (three lines that hand `status --fork-rehearse-data` to it), docs/rebuild.md ("The data rehearsal"), docs/run.md (one line under "Reading status"), tests/app-switch.test.ts, tests/helpers/fork_dataRehearsalCases.ts (the script's own cases, which the switch test file runs on the Mac lane), src/main/fork_rehearseData.test.ts, tests/helpers/fork_appSwitchWorld.ts (the switch tests' stand-in bundles and tools, moved out of tests/app-switch.test.ts so the file stays under the size warning line).

## Checked against upstream

Upstream v0.8.23 has no scripts/app-switch.sh, and its `status` command takes only `--json`.

## For the merge

Keep. Upstream has no equivalent. The hook in src/main/runStatus.ts sits at the top of `runStatusCommand`, before its usage check; keep it first if upstream reworks that function.
