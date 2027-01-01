# A Mac nobody is logged in to copies files and runs task commands

- Status: kept (compared with upstream main 31016ebd7; upstream still forks both helpers as utility processes only)
- Commits: `5696eb882` `b19b4760b` `014f88f19`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A computer that runs work starts its file copy and task command helpers as Electron utility processes once Electron is ready, as before. Before that, which on a Mac nobody is logged in to lasts the run's whole life, it starts the app's own program again as `work child <entry>`, with the run's Chromium switches, its own Chromium folder and a Node IPC channel. The command entry starts a worker thread per command inside that program. The child mode loads only the set-aside and command entries, refuses any other start, and exits when its parent disconnects. A copy whose process still cannot start, or stops before it answers, is refused in words naming the computer and what to do, never the process's error.

## Why

On a Mac nobody is logged in to, Electron never becomes ready, and `utilityProcess.fork` throws. A file asked for from another computer was refused with "utilityProcess cannot be created before app is ready", and every command a task ran there answered that the computer could not start it.

## Where it lives

src/main/host/helperProcess.ts, src/main/workChild.ts, the `work child` branch in src/main/index.ts and src/main/workCommand.ts, src/main/host/setAsideProcess.ts and axiProcess.ts, the refusal in src/core/files/fileReach.ts with the computer's name from src/core/helper/run.ts and src/core/files/homeFiles.ts, docs/helper.md ("Its helpers before Electron is ready"), and the tests in src/main/host/helperProcess.integration.test.ts (real Electron before it is ready), src/core/files/fileReach.test.ts and src/main/workCommand.test.ts

## Checked against upstream

Upstream main 31016ebd7 still calls `utilityProcess.fork` in src/main/host/setAsideProcess.ts and axiProcess.ts with no check that Electron is ready, and has no helperProcess.ts or `work child` mode. Its one commit since the recorded sync point in those two files is 09559d22b, which wraps each fork in `stopsWithoutWaiting` (a new src/main/host/stopWithoutWaiting.ts) so a stop never blocks the main thread on a Mac; it does not start a helper before Electron is ready.

## For the merge

Keep. The ready branch of `startHelperProcess` in helperProcess.ts, where both spawners fork their utility process, passes that fork straight to 09559d22b's `stopsWithoutWaiting`, as upstream's main-thread waits check requires of every utility fork; the app's own program started before ready stops with a plain signal from Node's `child_process`, which never blocks the main thread.
