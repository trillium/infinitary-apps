# The log names each function that took long to return

- Status: kept (compared with upstream release v0.8.25 5a1e12f1d)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream's log says which function was called and how long it took
- Forwarded: no
- Present in the tree: `scripts/fork_time-calls.ts` `src/shared/fork_slowCalls.ts` `src/core/fork_slowCallLog.ts` `src/core/storage/fork_slowCallLimit.ts` `src/renderer/src/app/fork_slowCallReports.ts` `src/renderer/src/settings/fork_SlowCallsRow.tsx` `src/shared/contract-changes/slow-calls.md` `docs/fork_slow-calls.md`

## What

The build puts a timer round every function of the app's main code and its window.
A call that takes 16 ms or longer to return is a line in the log with the function's name, its file and its time; an async function's whole time, its waits included, is a line from one second.
The functions round a slow one are not logged for its time, and a function that is slow again and again is one line a minute.
The lines are in the app's output, in `logs/slow-calls.log` and on the log page under Host log.
Log slow calls in Settings, General, sets another length or Off, and the first mate sets it with `slow-calls`.

## Why

The captain asked for performance "in the log itself such that I don't have to actually go looking for it", as "this function was called, it took this long to return", in the whole application.

## Where it lives

scripts/fork_time-calls.ts (the build's timers), src/shared/fork_slowCalls.ts (what a timer tells), src/core/fork_slowCallLog.ts (the lines, their files and their place in the Host log), src/core/storage/fork_slowCallLimit.ts, src/shared/fork_slowCallReports.ts and src/renderer/src/app/fork_slowCallReports.ts (the window's), src/shared/fork_slowCallActions.ts, src/renderer/src/settings/fork_SlowCallsRow.tsx, docs/fork_slow-calls.md

It edits files shared with upstream with a hook each: electron.vite.config.ts (the plugin in the main and renderer builds), src/core/index.ts (`startForkLogs`, which starts the tool-call feed too), src/main/ipc/index.ts (`handleWindowLogs`, which takes the interaction trail's note too), src/renderer/src/main.tsx (`followLogs`, both again), src/shared/channels/shell.ts (`windowLogChannels`), src/shared/actionCoverage.ts (`FORK_HOST_ACTION_EXCEPTIONS`) and tests/browser/bridge.ts (`FORK_STANDING_ANSWERS`, which holds the web view's and Talon's answers too); and the fork's log page (src/core/logLinks/hostLog.ts, src/main/webView/start.ts)

## Checked against upstream

Upstream v0.8.25 prints the time of its start's steps and of a minute pass that took 50 ms, and its freeze recorder keeps stalls of 50 ms or more in a file, in alpha builds alone. No tool on npm found by a search times every function of an app from a limit: the nearest time a bundler's plugins, or functions named one by one.

## For the merge

Keep. Nothing in upstream's code names a timer, so a merge meets only the hooks above. Code upstream adds that another realm runs from a function's own source text (`toString()`) would carry a timer that realm lacks; upstream's main build already forbids that (`scripts/minify-main.ts`). If upstream's build moves off `electron.vite.config.ts`, put `timeCallsPlugin` after its TypeScript step.
