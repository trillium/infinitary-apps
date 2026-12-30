# Work a crew stopped for a standing direction is woken when that direction is retired

- Status: kept (compared with upstream main d3de19abf)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

When a standing direction is retired, the first mate hears once about each started task waiting in the backlog on a crew stop that writes that direction's whole `d:` id in its why or until, or on its own park whose reason writes it, also when the first mate recorded the captain's stop on it later in the same stay (`held-for-retired-direction`). The wake names the task, the direction, its last wording and the stop's why and until or the park's reason, says to check the captain asked for no other wait when a captain stop was recorded after it, and says to start the task with `update_task` `start_now` and a reason naming the retirement when that is what it waited until. It runs at each knowledge write that retires a direction and at start; the inbox keeps it to one per stay and retirement. A revision that leaves the direction standing wakes nobody, a stay the captain began is never read, and the host starts nothing itself. The report's `stop.why` and `update_task`'s `reason` ask for a standing direction named by its `d:` id. General's "Restart work a retired direction held" (`retired-direction-wakes`) turns it off; it ships on.

## Why

FORK-1801, PAA-4, DOTF-433 and TRIL-6 stopped for the hard-stop direction and stayed in the backlog two days after the captain retired it: each crew stop wrote the direction's id, the first mate then recorded the captain's stop, which silences the next-move check, and nothing told the first mate when the direction ended. The first mate had parked others itself for the same hard stop, some naming its id in the park's reason.

## Where it lives

src/core/orchestrator/fork_heldForRetiredDirection.ts (the rule and its wake's words), wired in src/core/orchestrator/homeFirstmate.ts, its facts and words joined in src/core/orchestrator/noticeWakes.ts, the line that began the stay read through `TaskService.latestBacklogEntry` (`TaskEventStore.latestBacklogEntry`), the stop's description in src/core/pi/crewmateTaskTools.ts and the park reason's in src/core/pi/taskTools.ts. The switch: src/renderer/src/settings/fork_RetiredDirectionWakesRow.tsx, src/shared/fork_retiredDirectionWakesActions.ts and src/core/storage/settingsStore.ts (key `retired-direction-wakes`). docs/task-board.md ("A stop the crew declared"), docs/knowledge.md, docs-site settings.

## Checked against upstream

Upstream tells the first mate about a crew stop once, at the stop, through the next-move check, which a captain stop silences; nothing reads a direction's retirement against the stops that rest on it.

## For the merge

Keep. `homeFirstmate.ts`, `noticeWakes.ts`, `taskService.ts`, `taskEventStore.ts`, `crewmateTaskTools.ts` and `taskTools.ts` each hold a few lines; the rest is in fork-owned files.
