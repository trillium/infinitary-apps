# The jobs of a large change's journeys

Repo rule: this is how many GitHub jobs the fork's end-to-end tests run in, and no app behavior reads it.

The fork merges each upstream release as one change, which edits dozens of journeys and names most of the others.
Every edited journey runs three rounds on Linux and once more with all its tests on the Mac, and each job has 90 minutes.
After `scripts/journey-budget.ts` placed a request's journeys (`docs/testing.md`,
"Journeys on the pull request"),
the `choose-journeys` action runs `scripts/fork_journey-parts.ts`,
which gives a large change more jobs and leaves every other placement as it is.

## Linux

The fork has no batches, so the chooser never finds a batch's times, counts every journey as six minutes and starts at most the PC's five parts.
`largeLinuxParts` starts one part for every 40 file runs once that is more than five, at most `HOSTED_PARTS`, 20.
A file counts once for each of its rounds, so an edited one counts three times.
In run 53231234958 a file took about half a minute each time it ran, beside about five minutes of setup in each part.
Parts cut by a batch's measured times, and parts on the PC, stay as they are.

## Mac

`macParts` keeps one job up to 20 edited journeys, and starts one for every 20 past that.
It stops at five, since GitHub runs five Mac jobs at once for a personal account's repository.
Each job holds an even share of the edited and the other journeys of both lanes.
Only edited journeys add a job: the others run just their tests that need a Mac, 22 minutes for all 574 that run named.
A lone job keeps its name, "Selected app journeys (Mac)", and its artifacts theirs; one of several adds its part to each, such as `e2e-alone-mac-2`.

`tests/fork_journey-parts.test.ts` places that run's journeys with their recorded times and holds every part inside its limits.
