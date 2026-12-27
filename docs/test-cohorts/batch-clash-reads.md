# Many clash reads in one process

`src/core/batches/versionsClashEach.test.ts` has a budget of 10 s, as `practice.test.ts`.
It runs real git in a scratch repository at the run's own priority: many pairs of versions read for a clash in one git process, against each pair's own read.
