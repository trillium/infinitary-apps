# The project canvas's recheck and its read

`src/core/projectStages/fork_canvas.git.test.ts` keeps vitest's 5 s default.
It runs real git at the run's own priority: a throwaway project whose main line moves past a gate result's commit, counted by the project canvas's background recheck.

`src/core/projectStages/fork_canvas.core.test.ts` boots the whole core, with git at the run's own priority and the login shell, and reads the project canvas over its channel and through the first mate's tools.
Its budget is 60 s on its boot.
