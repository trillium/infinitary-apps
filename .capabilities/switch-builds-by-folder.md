# The app switch points the jobs at a build's own folder and renames nothing

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: `ede78feab` `2c973513d` `eda6d777c` `38e27d47f`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/app-switch.sh` `scripts/fork-home-install.sh` `scripts/app-hotfix.sh` `scripts/fleet-upgrade.sh` `src/core/helper/fork_runsFrom.ts` `src/core/helper/fork_liveBuild.ts` `src/core/helper/fork_liveBuild.test.ts` `src/core/devices/fork_sentAppName.ts` `src/core/devices/fork_sentAppName.integration.test.ts` `tests/app-switch.test.ts` `tests/fork_app-switch-hold.test.ts` `tests/fork_app-switch-load-runs.test.ts` `tests/helpers/fork_appSwitchWorld.ts` `scripts/fork_mac-unit-tests.ts` `docs/rebuild.md`

## What

`scripts/app-switch.sh switch` no longer renames two bundles. Every build keeps the folder it was installed in, and the switch writes the new build's own program into the run and work jobs' files, in the place of the old one's, then loads the jobs again. Each file's other keys stay, its environment keys among them, and the files that are not loaded but would start a job at the next login are written too. It is still a stop-and-start switch: the window quits, the agents stop, the new build starts and must answer, and the same switch runs the other way once when it does not, putting each file back byte for byte.

Because no folder moves, a load run and its supervisor go on running from the old build's folder through a switch and no longer refuse or delay one; `--wait-idle` and `--hold-runs 0` are accepted from an older command line and do nothing, and the switch no longer asks the load line to start no new run ([app-switch-holds-new-runs.md](app-switch-holds-new-runs.md)). `live` prints the folder the jobs start from: launchd's own answer first, then the link the switch keeps at `.switch/live`, then `Infinitary.app` in the app folder, the build a Mac ran before its first switch by folder. `rollback` goes back to the folder the last switch left.

Two leftovers of the stopped agents do not hold a switch or a rollback back. Once the app's own programs are gone, the script ends Electron's crash reporter, which any program that inherited its crash port keeps alive, and leaves a git cleanup of a repository (`git maintenance run` and every git under it) to finish from the old folder.

Three things leave a build's folder alone while a process runs from it. The app's own clean-up of copies beside its recorded one skips such a folder (a hook in `retireStrays`). The nightly install's clean-up skips it, and skips the running build whatever its age. A run that follows its installed program reads only its own program's file, which a switch no longer changes.

A window that starts the run itself writes the run job's file anew; where a switch has run, a window that is another build's writes the live build's program (a hook in `commandStarter`), so a window opened from an older folder does not point the job back at that build. It reads the live build by the rule `live` owns, launchd first and then the link, before each start and each change of Start at login. The switch also quits every build's window before it stops the agents.

A home that runs from a build's own folder sends the other Macs its app as `Infinitary.app`, over the connection and over SSH (a hook in `packApp`). Without it the archive carries the folder's name, `Infinitary-<version>.app`: an update refuses another app than the one it keeps, and the SSH scripts start the program the folder is named after, which the bundle does not hold.

## Why

Renaming a bundle meant everything that ran from it had to stop first, so a crew's load run refused or starved a switch, and a helper started from a renamed path crashed its run. A crash reporter or a git cleanup that outlived the agents failed five switches on one Mac in December 2026, each of which stopped the running crew for nothing. This is the second part of the plan for upgrades that do not stop the crew: later parts start a new build beside a crew that keeps running from the old folder. The switch script, the nightly install, the hotfix lane and the fleet upgrade are repo rules for the fork's own Macs; the three hooks are app changes in fork builds.

## Where it lives

scripts/app-switch.sh (live_bundle, point_jobs, restore_jobs, stop_home, processes_of, settle_leftovers, cmd_live), scripts/fork-home-install.sh (prune_side_folder, runs_from, the live read), scripts/app-hotfix.sh (the live read), scripts/fleet-upgrade.sh (live_bundle in the worker), src/core/helper/fork_runsFrom.ts with its hook in src/core/helper/background.ts (`retireStrays`), src/core/helper/fork_liveBuild.ts with its hook in src/main/commandStarter.ts, src/core/devices/fork_sentAppName.ts with its hook in src/core/devices/appArchive.ts (`packApp`), docs/rebuild.md ("Switching between two builds", "Which build is live", "What the other Macs are sent", "Switch"), docs/run.md (one sentence under "The window starts it"), tests/app-switch.test.ts and its stand-ins in tests/helpers/fork_appSwitchWorld.ts (shared with tests/fork_app-switch-hold.test.ts, which holds the hold's and the kept fixes' cases, and with tests/fork_app-switch-load-runs.test.ts, the switch among real load runs), tests/fork-home-install.test.ts, tests/fleet-upgrade.test.ts, scripts/fork_mac-unit-tests.ts (the fork's own test files that need a Mac, which scripts/mac-unit-tests.ts holds through one line).

## Checked against upstream

Upstream v0.8.23 6808758448 has no scripts/app-switch.sh. Its `retireStrays` deletes every other copy beside the recorded one with no look at what runs from it, and its window writes the run agent's file with its own program. Its `packApp` (v0.8.24 4bba6f4b7) archives the bundle under its folder's name, which upstream never changes.

## For the merge

Keep. The three hooks are small: in `retireStrays` the condition `!(await runs(join(kept, entry)))` with the `folderRuns()` call before the loop, and in `commandStarter` the `startsLiveBuild(context, options.flavor, { ... })` call around the starter it returns. If upstream changes how the window chooses the program its run agent starts, or adds a call that writes the run agent's file, keep the fork's read of the live build before it. In `packApp`, the spread of `sentUnderAppName(bundle)` before tar's `-C`; if upstream packs the app another way, give that way the same name.
