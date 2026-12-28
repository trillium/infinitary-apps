# The work service and the first mate's run opt out of macOS's low-swap pause

- Status: kept (compared with upstream main 31016ebd7; a search of its source finds no `proc_setpcontrol`)
- Commits: `f2da8e923` `4e0bbc669`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/main/host/fork_lowSwapPause.ts`

## What

On a Mac, every `work ...` start, `work child` helpers included, and `run` call `proc_setpcontrol(0)` once at the start of the main module, through koffi. It clears the mark (kernel flag 0x400) that Electron's main process arrives with. A failure is logged and the start goes on. The window's process is left as it is.

## Why

When swap ran out, macOS suspended the work service first ("suspending ... due to swap exhaustion" in the kernel log) and the window seconds later. A suspended first mate run stops itself. The services stayed paused until relaunched by hand. The `work child` helpers start as the app's own program and arrive marked like any Electron main, so the guard is every `work` start, not `work run` alone; programs the helpers run for crew sessions are not Electron and are not marked.

## Where it lives

src/main/host/fork_lowSwapPause.ts, the one call after the command words are read in src/main/index.ts, and the Mac flag read in the run-work journey (tests/e2e/run-work.spec.ts, with tests/helpers/fork_kernelProcessFlags.ts)

## Checked against upstream

Release v0.8.22 (58944c7bd) withdraws the same permission for `work run` and `run` (src/main/host/macPauseMark.ts). The fork keeps its call because it also covers the `work child` helpers and the other `work` commands.

Upstream main 31016ebd7 has no `proc_setpcontrol`; the same fault very likely exists there, and an upstream issue waits for the captain's yes.

## For the merge

Keep. Re-add the two lines in src/main/index.ts if upstream moves its command words.
