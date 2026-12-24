# The work service and the first mate's run opt out of macOS's low-swap pause

- Status: kept (compared with upstream main 31016ebd7; a search of its source finds no `proc_setpcontrol`)
- Commits:
- Upstream change: none
- Present in the tree: `src/main/host/lowSwapPause.ts`

## What

On a Mac, `work run` and `run` call `proc_setpcontrol(0)` once at the start of the main module, through koffi. It clears the mark (kernel flag 0x400) that Electron's main process arrives with. A failure is logged and the start goes on. The window's process is left as it is.

## Why

When swap ran out, macOS suspended the work service first ("suspending ... due to swap exhaustion" in the kernel log) and the window seconds later. A suspended first mate run stops itself. Programs the service starts are not marked, so macOS has nothing of theirs to suspend.

## Where it lives

src/main/host/lowSwapPause.ts, the one call after the command words are read in src/main/index.ts, and the Mac test in src/main/host/lowSwapPause.integration.test.ts with its stand-in app tests/helpers/lowSwapPauseApp.ts

## Checked against upstream

Upstream main 31016ebd7 has no `proc_setpcontrol`; the same fault very likely exists there, and an upstream issue waits for the captain's yes.

## For the merge

Keep. Re-add the two lines in src/main/index.ts if upstream moves its command words.
