# A running job and a long heavy-run wait wake a model only when it has something to do

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: `df96fe492` `8e25df5f5`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/placed/lineWait.ts` `src/core/placed/computerNotices.ts` `docs/heavy-runs.md` `docs/report-sort.md` `src/core/prompts/contract-revisions/line-wait-only-when-actionable.md`
- Absent in the tree: `askForCheckBack` in `src/core/orchestrator/crewTurns.ts`

## What

A crewmate whose turn ends with a background job still running is no longer woken only to say how long the job needs: the job's end, its failure, the job bound and a `check_back` the crewmate declares itself still wake it. A heavy run that waited 30 minutes in a computer's line wakes the first mate only when typed facts leave something to do, a task it could move to a computer with room (`movable`) or a run held for disk space (`run.diskFreeBytes`); any other long wait becomes one timeline line on its task ("Waited N minutes in the heavy-run line on X"), remembered by the same once-name so a restart does not show it again.

## Why

The captain's usage review for the week to Dec 15 counted 304 wakes that only asked a crewmate for a number of minutes (about $30) and 69 first mate turns on a heavy-run wait that did nothing (about $5).

## Where it lives

src/core/orchestrator/crewTurns.ts (the ask removed), src/core/orchestrator/idleLadder.ts (upstream's 15-minute ask left uncalled), src/core/orchestrator/jobWakes.ts, src/core/placed/lineWait.ts (`hasSomethingToDo`, the `show` option), src/core/placed/computerNotices.ts, src/shared/i18n/messages/en/feed.json (`feedHeavyRunWaited`), docs/heavy-runs.md, docs/report-sort.md and the tests lineWait.test.ts, computerNotices.integration.test.ts, lineKeep.test.ts, placedJobs.test.ts and idleLadder.waits.test.ts

## Checked against upstream

Upstream's 903528e39d (least-held task starts first, a quiet run wakes its crewmate) and 697a8e1895 (the line-wait wake names the line's own room) are in the fork through the v0.8.20 merge. Neither stops the check-back ask or the line-wait wake for a wait with nothing to move.

Upstream v0.8.23's ec43eb4b6d2 asks about a running job 15 minutes after the turn ended (`TimedWaits.askAboutJob`, `JOB_ASK_MS`). The fork's `src/core/orchestrator/idleLadder.ts` leaves out the one call to it, so the question never goes; the turn's `jobLeftAt` record and the put-off hold it ends stay upstream's.

## For the merge

Keep. If upstream changes `LineWait`'s constructor, keep the `show` option and `hasSomethingToDo`; if it rewrites the wake's words, the wake still goes out only for a task that could move or a disk-held run.
Upstream v0.8.23's `src/core/placed/placedLostPlace.test.ts` waited out the question about a running job before a power cut; on the fork its case lets the turn rest idle while the job runs, with no question and no answer to it, and still hears the job's end after the cut.
