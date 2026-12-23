# A Playwright run under a load hold stays in the hold's process group

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `8ec0900bb`
- Upstream change: none
- Present in the tree: `scripts/held-playwright.ts` `tests/held-playwright.test.ts` `docs/testing.md`

## What

Under a load hold (`INFINITARY_LOAD_HOLD`), `scripts/journey-runs.ts` and the run-alone pass (`scripts/e2e-alone.ts`) start Playwright as the project's own command, `node_modules/.bin/playwright`, with the arguments that followed `pnpm exec playwright`. With no hold, as in CI, and on Windows, they start `pnpm exec playwright` as before. So `node scripts/local-mac-journeys.ts` runs its rounds' Playwright and its workers in its one hold's process group, and the journeys' nested ask in Playwright's setup is admitted there. Each app a worker launches still leads a group of its own, since Playwright starts it detached, as it does with no hold; the line counts that memory through its credit for growth outside held groups (`docs/heavy-runs.md`).

## Why

The fork's Macs run pnpm 12 from nix as their system pnpm, which starts each command in a process group of its own, the project's pinned pnpm 11 it switches to included. The local Mac journey route's Playwright then ran outside its hold's group, and the load line refused the journeys' nested ask with "The inherited hold does not belong to this running process group." after the build, with no test run, every time, on the fork's main as on a branch. The line also measured none of the work under pnpm: 249 MiB in the group, against the 3584 MiB declared, through the whole build. A process started directly by the route stays in the group, and its nested ask is admitted.

## For the merge

The fork's lines in upstream's files are an import in `scripts/journey-runs.ts` and `scripts/e2e-alone.ts`, three spawns that read `...heldPlaywright(args)` where they read `"pnpm", args` (the round's `spawnSync` in `journey-runs.ts`, `listLater` and `runAlone` in `e2e-alone.ts`), and one sentence in `docs/testing.md` after "Nested launchers reuse that hold". A merge of upstream that rewrites those spawns must keep the call; `tests/held-playwright.test.ts` holds the command it returns. `pnpm build` inside the route still runs in pnpm's group: it asks the line nothing, so nothing is refused, but the line measures none of its memory. The same holds for `pnpm test:repeats`' Vitest rounds and `pnpm check:changed`'s `pnpm exec` steps; FORK-1278 owns that gap.

## Where it lives

scripts/held-playwright.ts, scripts/journey-runs.ts, scripts/e2e-alone.ts, tests/held-playwright.test.ts, docs/testing.md (selected Mac-required cases)
