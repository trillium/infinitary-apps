# A task browser's loopback connections held in a relay process

- Status: superseded (compared with upstream release v0.8.23 6808758448)
- Commits: `1393ee9b7` `a5425c861` `459c44fae`
- Upstream change: `3d96fe63e`
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A task browser's loopback connections go through a relay process, with a guard against the app ending itself on a connection it holds.

## Why

A stop of a task's local server had ended the app, which held a connection to it.

## Where it lives

src/core/browser (connectionGuard)

## Checked against upstream

The fork's added lines in connectionGuard.ts, taskBrowserOptions.ts and homeTaskBrowsers.ts are absent upstream. Upstream's browser commits since the sync point (298355b32, 09bbad378, 81105ea0f, d3e72fc6e, 909f164bb) do not add a relay. a5425c861 is a focus wait in an unrelated browser test.

## Superseded

Upstream v0.8.23's 3d96fe63e (keep the app off a dev server's port so stopping it never stops the app) does the same job: the connection guard asks a helper process (`src/core/browser/localDials.ts`, `localDialProcess`) for each connection to this computer's own servers.
The rebuild on v0.8.23 takes upstream's helper and unwires the fork's relay: no guard, host or build entry starts it.
The relay's files and its integration test are removed, with the captain's yes for the test: `src/core/browser/loopbackRelay.ts`, `src/core/browser/loopbackRelayProcess.ts`, `src/main/host/loopbackRelayProcess.ts` and `src/core/browser/loopbackRelay.integration.test.ts`. The loopback case the test covered is now the local dial helper's own integration test (`src/core/browser/localDials.integration.test.ts`).
