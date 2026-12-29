# A crewmate's commit and push run the person's hooks

`src/core/workspace/fork_crewHooksRun.integration.test.ts` keeps vitest's 5 s default (Mac slowest case 1.3 s).
It runs real git: the bundled git commits and pushes to a scratch bare repository through the person's hook files and configured hooks.
