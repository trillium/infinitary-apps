# A crew host and the app that returns to it

`src/core/crewHost/fork_crewHost.integration.test.ts`,
`fork_crewHost.owners.integration.test.ts`, `fork_hostBrowsers.integration.test.ts` and `fork_taskHolder.integration.test.ts` are integration files:
each runs the real host and the app's side of it in one process,
over a real loopback door,
with the real outbox thread and files and a scripted conversation that speaks on the clock (`tests/helpers/fork_crewHostWorld.ts`).
Their cases have 15 s (Mac slowest case 2.4 s on a busy computer).

`src/core/claude/fork_sharedStores.integration.test.ts` is one too: each case forks a second real process that marks the same Claude store, since the guard tells its holders apart by process.
Its bundle is built once, with 60 s; its cases keep the 5 s default (0.7 s for all four).
