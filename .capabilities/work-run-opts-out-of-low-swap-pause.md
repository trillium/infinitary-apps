# The work starts upstream's call never reaches opt out of macOS's low-swap pause

- Status: partly superseded (compared with upstream release v0.8.23 6808758448)
- Commits: `f2da8e923` `f0d64ae8c` `8affdcd10`
- Upstream change: `a62b28b69`
- Lifetime: permanent
- Remove when: upstream withdraws the mark in a `work run` Electron never becomes ready in, and in `work connect`; the `work child` part stays as long as that mode does (helpers-before-electron-is-ready.md)
- Forwarded: no
- Present in the tree: `src/main/host/fork_lowSwapPause.ts` `tests/e2e/fork_work-low-swap.spec.ts`

## What

An Electron main process arrives with a mark (kernel flag 0x400) that lets macOS suspend it when swap runs out. Upstream's a62b28b69 withdraws it for `run` and `work run` once Electron is ready, and logs what it read before and after.

On a Mac, the fork calls `proc_setpcontrol(0)` through koffi for the `work` starts that call never reaches:

- a `work run` in which Electron is not ready after 10 seconds, through upstream's own `withdrawPausePermission`, so its `work.log` holds the same `[pause]` line;
- every other `work ...` start, `work child` helpers and `work connect` included, once at the start of the main module. A failure is logged and the start goes on.

The window's process is left as it is.

## Why

When swap ran out, macOS suspended the work service first ("suspending ... due to swap exhaustion" in the kernel log) and the window seconds later. The services stayed paused until relaunched by hand.

On a Mac nobody is logged in to at the screen, Electron never becomes ready and the work service serves its home all the same, so upstream's call never comes there. The `work child` helpers start as the app's own program and arrive marked like any Electron main; programs the helpers run for crew sessions are not Electron and are not marked. `run` needs nothing of the fork's: it starts its core only once Electron is ready.

The call must not come before upstream's in a start Electron becomes ready in: it did for every `work` start and `run` when the fork moved onto v0.8.23, so upstream's line read "mark 0x0 before" and upstream's two Mac journeys that expect "mark 0x400 before" failed.

## Where it lives

src/main/host/fork_lowSwapPause.ts, the one call after the command words are read in src/main/index.ts, docs/run.md ("Never paused by macOS"), and the Mac journeys in tests/e2e/fork_work-low-swap.spec.ts; the Mac flag read in the run-work journey (tests/e2e/run-work.spec.ts, with tests/helpers/fork_kernelProcessFlags.ts) reads upstream's call

## Checked against upstream

Release v0.8.23 6808758448 calls `keepServerUnpaused(app.whenReady())` (src/main/host/macPauseMark.ts) from src/main/runLife.ts for `run` and from src/main/work.ts for `work run` alone. Nothing withdraws the mark in a `work run` before Electron is ready, nor in `work connect`, and upstream has no `work child` mode.

## For the merge

Keep. Re-add the two lines in src/main/index.ts if upstream moves its command words. If upstream stops waiting for Electron to be ready, drop the `run` branch of `optOutOfLowSwapPause`; if it covers every `work` start, drop the rest.
