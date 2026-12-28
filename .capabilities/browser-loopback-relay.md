# A task browser's loopback connections held in a relay process

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `1393ee9b7` `a5425c861` `711bf015c`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A task browser's loopback connections go through a relay process, with a guard against the app ending itself on a connection it holds.

## Why

A stop of a task's local server had ended the app, which held a connection to it.

## Where it lives

src/core/browser (loopbackRelay, connectionGuard), src/main/host/loopbackRelayProcess.ts

## Checked against upstream

The fork's added lines in connectionGuard.ts, taskBrowserOptions.ts and homeTaskBrowsers.ts are absent upstream. Upstream's browser commits since the sync point (298355b32, 09bbad378, 81105ea0f, d3e72fc6e, 909f164bb) do not add a relay. a5425c861 is a focus wait in an unrelated browser test.

## For the merge

Keep. The relay's `utilityProcess.fork` in src/main/host/loopbackRelayProcess.ts goes straight to upstream's `stopsWithoutWaiting` (09559d22b), as upstream's main-thread waits check requires of every utility fork, so stopping the relay never holds the main thread on a Mac.
