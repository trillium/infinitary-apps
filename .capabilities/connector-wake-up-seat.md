# A connected program reads the first mate's wake-ups first, for one session

- Status: kept (compared with upstream v0.8.23 6808758448)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/connector/fork_wakeUpSeat.ts` `src/core/connector/fork_wakeUpTools.ts` `src/core/orchestrator/fork_seatWakes.ts` `src/renderer/src/settings/fork_WakeUpSeatRow.tsx` `src/shared/fork_wakeUpSeat.ts` `tests/e2e/fork_wake-up-seat.spec.ts`

## What

Settings, Integrations, Connected services has Send first mate wake-ups here first, until you quit on each connected program's row. While it is on, each wake-up on the first mate's lane that is not the captain's own (a crewmate's report, a failed task, settled checks, an automation's run) waits up to a minute for that program, which reads it with `wake_ups` and answers it, changes it or passes it on with `wake_up`; left alone, it goes to the first mate as the app wrote it. The seat is in memory only, so it is off at every start, and only a window or the first mate on the captain's own typed words turns it on: a program, an admin program, the command and words through a program are refused. It goes on only for a program that is connected, not paused, not limited to one project and holds both read and talk (or Allow everything), since one that cannot read or cannot answer would only make every wake-up wait out its limit.

A wake-up the program answered, changed or passed on with a note reaches the first mate as one `connector-handled` record in its place: what the program did and said, why, each choice as done or open, the calls the app saw the program make while it held the wake-up, what is still open, and the wake-up as the app wrote it. The record has the origin `agent` and is read as a notice that can create nothing. Activity and the task's record carry a line From the program, and each choice with a task is a decided entry on that task's record.

## Why

The captain asked for the connected program that runs their Duet controller to sit in front of the first mate, with everything it does shown as that program's and never as the first mate's, off unless they switch it on.

## Where it lives

src/core/connector/fork_wakeUpSeat.ts (the seat), src/core/connector/fork_wakeUpTools.ts (`wake_ups`, `wake_up`), src/core/orchestrator/fork_seatWakes.ts (the record's facts and words), src/renderer/src/settings/fork_WakeUpSeatRow.tsx (the switch), src/shared/fork_wakeUpSeat.ts (who may hold the seat, asked by the home and by Settings), src/shared/contract-changes/connector-wake-up-seat.md, src/core/prompts/contract-revisions/connector-wake-up-seat.md, docs/connector.md ("The wake-up seat"). Hooks in files that were there before: `fork_dueAt` in src/core/storage/inboxStore.ts, the `connector-handled` branch of `heldReadOf` in src/core/orchestrator/turnSources.ts, `SeatFacts` and `SEAT_WORDS` in src/core/orchestrator/wakes.ts, `seatTick`, `seatUsable` and three `seat?.left` calls in src/core/connector/connector.ts, the tools and `noteCall` in src/core/connector/connectorTools.ts, the seat's construction in src/core/connector/homeConnector.ts and src/core/services.ts, `wakeUpSeatMs` in src/core/standIns.ts, `wakeUps` on the service view and the tick in src/shared/connector.ts, the older-view field drop in src/core/connection/cardCompatibility.ts and viewHello.ts, the row in src/renderer/src/settings/ConnectorsSection.tsx, the `{wakeUps}` tick in src/shared/wordsSettingsActions.ts, `SeatWakeKind` in tests/helpers/wakeWords.ts, `wakeUpSeatMs` among the closed stand-ins in tests/helpers/closedRun.ts, and the journey's line in tests/e2e/desktop-suites.ts. The docs site section is English only (.capabilities/english-only/docs-site.txt).

## Checked against upstream

Upstream v0.8.23 6808758448 has no connector, so nothing reads a first mate's wake-up before it (git grep for "wake_ups" and "connector-handled" finds nothing there). Its `InboxStore.onEnqueue` and `next_attempt_at` are what the seat rides on.

## For the merge

Keep. It rides on the connector entry (axi-connector.md). Upstream's files carry only small hooks: `fork_dueAt` in src/core/storage/inboxStore.ts; the `connector-handled` branch of `heldReadOf` in src/core/orchestrator/turnSources.ts; `SeatFacts` in `WakeFacts` and `SEAT_WORDS` in `WAKE_WORDS` in src/core/orchestrator/wakes.ts; `wakeUpSeatMs` in src/core/standIns.ts, its case in standIns.test.ts and its line among the closed stand-ins in tests/helpers/closedRun.ts; the seat's construction in src/core/services.ts; the older-view field drop in src/core/connection/cardCompatibility.ts and viewHello.ts; `SeatWakeKind` in tests/helpers/wakeWords.ts; the journey's line in tests/e2e/desktop-suites.ts; one sentence in docs/inbox.md and the connector line of docs/README.md. Re-add each where upstream reshapes the place it sits in. A wake kind upstream adds that the captain waits on after their own click, that the host follows by its kind once queued, or that is the first mate's own continuity goes in `NEVER_HELD` in fork_wakeUpSeat.ts; v0.8.23's `command-answered` and `unasked-stop` are there.
