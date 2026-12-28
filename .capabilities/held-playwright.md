# Work a load hold starts through pnpm stays in the hold's process group

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `8ec0900bb` `b49ed7aed` `3139119dd`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/held-pnpm.ts` `tests/held-pnpm.test.ts` `docs/testing.md`

## What

Under a load hold (`INFINITARY_LOAD_HOLD`), on macOS and Linux, the commands the fork's test tooling would start through pnpm start as the project's own commands instead, through `sh`, in the hold's process group: `pnpm exec <command>` runs the command found first in `node_modules/.bin`, with that folder first on its PATH, and a script, such as `pnpm build`, runs package.json's `pre` script, the script and its `post` script from the project's root. That covers `scripts/journey-runs.ts`' rounds and the run-alone pass's Playwright (`scripts/e2e-alone.ts`), `node scripts/local-mac-journeys.ts`' build, `test:repeats`' Vitest rounds (`scripts/unit-repeats.ts`) and `check:changed`'s Biome and adherence ESLint steps (`scripts/check-changed.ts`). With no hold, as in CI, and on Windows, they go through pnpm as before. So the journeys' nested ask in Playwright's setup is admitted in the local Mac route's hold, and the line measures the build's, the rounds' and the lint steps' memory. Each app a journey worker launches still leads a group of its own, since Playwright starts it detached, as it does with no hold; the line counts that memory through its credit for growth outside held groups (`docs/heavy-runs.md`).

## Why

The fork's Macs run pnpm 12 from nix as their system pnpm, which starts each command in a process group of its own, the project's pinned pnpm 11 it switches to included, and has no setting that keeps the caller's group. The local Mac journey route's Playwright then ran outside its hold's group, and the load line refused the journeys' nested ask with "The inherited hold does not belong to this running process group." after the build, with no test run, every time (FORK-1263). The line also measured none of the work under pnpm: 249 MiB in the route's group, against the 3584 MiB declared, while its build ran at about 5.6 GiB in pnpm's group; a held Vitest round read 71 MiB while its own esbuild service held 2.6 GB (FORK-1278). A process started directly by the gate stays in the group, where the line measures it and its nested ask is admitted.

## For the merge

The fork's lines in upstream's files are one import and the spawns that read `...heldPnpm(...)` where they read `"pnpm", ...`: the round's `spawnSync` in `scripts/journey-runs.ts`, `listLater` and `runAlone` in `scripts/e2e-alone.ts`, the build in `scripts/local-mac-journeys.ts`, with a `pnpm exec true` before it that keeps pnpm's check that the install matches the lockfile, both round runners in `scripts/unit-repeats.ts` (the reach rounds' and the local rounds'), and the step `run` in `scripts/check-changed.ts`, which maps a step whose command is `pnpm`. Upstream's `biome.json` lists `tests/held-pnpm.test.ts` among the integration files, `scripts/unit-reach-links.ts` lists it among the split owners' readers, since it reads `scripts/unit-repeats.ts`, `docs/test-cohorts.md` gives it a row, and `docs/testing.md` has one sentence after "Nested launchers reuse that hold" and two after "says nothing it already said before it waited". A merge of upstream that rewrites those spawns must keep the call; `tests/held-pnpm.test.ts` holds the command it returns. A `pnpm` command a test starts itself, and one wrapped in `infinitary-load-axi run`, such as an install, still run their work in pnpm's group, as `docs/testing.md` says.

## Where it lives

scripts/held-pnpm.ts, scripts/journey-runs.ts, scripts/e2e-alone.ts, scripts/local-mac-journeys.ts, scripts/unit-repeats.ts, scripts/check-changed.ts, tests/held-pnpm.test.ts, biome.json, scripts/unit-reach-links.ts, docs/testing.md (selected Mac-required cases; a local heavy run's place), docs/test-cohorts.md
