# What the fork's night found

Repo rule, for the fork alone: a red night of main's check updates one task that names the failed tests and what merged since the last green night.
`fork-main-night.yml` starts the night's runs and ends (`.capabilities/fork-ci-and-test-gates.md`, "The fork's nightly main check").
No merge, batch or release waits for the reading.

## Reading a night

`.github/workflows/fork_main-night-result.yml` reads the night once its runs ended (`scripts/fork_main-night-result.mjs`),
at 09:47 UTC,
1:47 AM Pacific standard time,
and again at 12:47 UTC for a night that waited longer for machines.
The night's runs are `main.yml`'s,
`share-page.yml`'s and `source-journeys.yml`'s,
as the night's own token started them;
a run a person starts is no part of a night,
and a workflow the night started no run of is named as such.

A red night fails the reading, and its log says:
- each failed test, under its job, as the job's log names it (`failedTestFiles` in `scripts/batch-failures.mjs`, which hands each line that names one to its caller);
- each job that did not pass and names no test, with the step it ended at;
- each job GitHub never placed on a runner (`scripts/unplaced-jobs.mjs`, "The job was not acquired by Runner of type hosted"), apart, since no test ran there and none failed;
- what merged since the last green night, one line a merge, without the commits that touch only `.capabilities/` or `release-notes/`.
  A night is green when all three runs passed.
  While no night has been, it names what merged since the night before, and says so.

A night is read once: a later scheduled reading says which run read it and passes, until main moves and a new night starts.
A run started by hand always reads, the newest night or the one whose `main.yml` run it is given.

## The task a red night updates

An Automation rule on GitHub's "A workflow run fails", filtered to the workflow `fork_main-night-result` on the branch `main`, updates the task.
Its prompt:

> The fork's night found main red.
> Read the failed run's log: it names each failed test with its job, the jobs that did not pass and name no test, the jobs GitHub never placed on a runner, and what merged since the last green night.
> Keep one open task for the fork's red nights. If one is open, add this night to it; otherwise start one whose goal names the failed tests and those merges.
> Beside a failed test that another open task already names as broken on main, write that task's key, and leave its repair there.
> Say the jobs GitHub never placed ran no test. Never name a failed test for one, and never start a repair for one.
> A night that names no failed test and no other job that did not pass is added to the open task, and starts none.
> The task's work is to find which change broke each test and fix forward, never to weaken or skip the check.

`tests/fork_main-night-result.integration.test.ts` runs the workflow's own step on recorded nights.
