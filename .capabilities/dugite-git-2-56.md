# The bundled git moves to 2.56.1 and configured hooks run for crewmates

- Status: superseded (compared with upstream release v0.8.23 6808758448)
- Commits: `0b46f9c0d` `24defbfec`
- Upstream change: `fa34d1583`
- Absent from the tree: `src/core/workspace/fork_gitHooksOff.ts` `src/core/workspace/fork_gitHooksOff.integration.test.ts`
- Present in the tree: `src/core/workspace/gitHooksOff.ts` `src/core/workspace/gitHooksOff.integration.test.ts` `src/core/workspace/fork_crewHooksRun.integration.test.ts`

## What

The fork takes upstream fa34d1583a ahead of the merge that brings it: dugite moves from 3.2.3 to 3.3.4, so the macOS git the app bundles goes from 2.53.0 to 2.56.1 and crew pushes run hooks set in the person's Git configuration (`hook.<name>.event`, read from git 2.54 on). The app's own git steps keep skipping the person's hooks on every git: `core.hooksPath=/dev/null` turns off hook files, `hook.<event>.enabled=false` turns off configured hooks from git 2.55 on, and on git 2.54 each configured hook is turned off by its name, read before the command (`src/core/workspace/gitHooksOff.ts`, `src/core/workspace/git.ts`).

The fork's copy adds the `Hooks` section to docs/forge.md, the new integration file's row and 5 s budget to docs/test-cohorts.md, its entry in biome.json's unit-cohort exclusions and in scripts/mac-unit-tests.ts, and the git-version floor check in tests/release-contract.test.ts (2.55 or newer). It runs its own git reads through the existing GitStarts queue by exporting a shared `gitStarts` instance in src/core/workspace/gitStarts.ts.

## Why

The fleet's pre-push config hook (`hook.workflow-time-limits`) was skipped by crewmate pushes on a Mac because the app bundled git 2.53.0. Raising the pin makes git read configured hooks; turning them off by event keeps the app's own commit, push and working-copy steps from running a person's hooks.

## Where it lives

src/core/workspace/gitHooksOff.ts, src/core/workspace/gitHooksOff.integration.test.ts (upstream's files since the rebuild on v0.8.23; the fork's `fork_` copies of both are gone), src/core/workspace/fork_crewHooksRun.integration.test.ts (the fork's own test that a crewmate's commit and push run the person's hook files and configured hooks and still land, while the app's own run none), src/core/workspace/git.ts, src/core/workspace/gitStarts.ts, src/core/workspace/gitRouteReads.test.ts, src/core/workspace/gitWorktreeCommands.test.ts, package.json, pnpm-lock.yaml, NOTICE, tests/release-contract.test.ts, biome.json, scripts/mac-unit-tests.ts, docs/forge.md ("Hooks"), docs/test-cohorts.md ("Budgets"), release-notes/changes/configured-git-hooks.json

## Checked against upstream

Upstream main 680875844 holds fa34d1583a, which makes the same dugite 3.3.4 and git 2.56.1 change and the same gitHooksOff code, tests, docs section and release note. Upstream's docs/test-cohorts/configured-git-hooks.md is not added because the fork still keeps the single docs/test-cohorts.md; its row is in that table instead.

## For the merge

Upstream's fa34d1583a replaces this whole entry. The fork carried its new files under `fork_` names (the two the Absent line above names); the rebuild on v0.8.23 dropped both and took upstream's src/core/workspace/gitHooksOff.ts and src/core/workspace/gitHooksOff.integration.test.ts. Drop the fork commits' copies of the files it edits, take upstream's version of src/core/workspace/git.ts and src/core/workspace/gitStarts.ts (upstream's later gitStarts.ts has its own `gitStarts` instance), and keep this entry's row as superseded until it is deleted with the rest.

## Superseded

The rebuild on upstream v0.8.23 dropped the fork's two copies and took upstream's `src/core/workspace/gitHooksOff.ts` and `src/core/workspace/gitHooksOff.integration.test.ts`, with upstream's git.ts, gitStarts.ts, docs and checks, as For the merge says.
