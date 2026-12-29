# Cards name the screen step they need, and the window pages through them

- Status: kept (compared with upstream main e018d3cd81 as merged in v0.8.20; upstream has no screen step on a card)
- Commits: `1e94c3015` `5a4d706a5`
- Upstream change: none
- Present in the tree: `src/shared/fork_screenStep.ts` `src/core/orchestrator/fork_screenStepMark.ts` `src/renderer/src/app/fork_screenSteps.ts` `src/renderer/src/cards/fork_ScreenStepMark.tsx` `docs/card-authoring.md` `src/shared/contract-changes/card-screen-step.md` `src/shared/fork_screenLock.ts` `src/core/connection/fork_screenStepInput.ts` `src/core/orchestrator/fork_screenLockWords.ts` `src/core/fork_homeScreenSteps.ts` `src/shared/contract-changes/card-screen-step-input.md`

## What

`emit_card` takes an optional typed `screen_step` (`where`, `kind`, `open`, `why_only_you`), kept as `Card.screenStep` in the `cards.screen_step_json` column. The host sets it itself from typed facts: a browser hand-off card, a Secrets keep or bring card at the first mate's computer, and a required step with a terminal command or a site. The card head shows "Screen step · <where>" in every catalog language, the strip under the body says why only the captain can and links the page, the System Settings pane (on a Mac's window only) or the command. The connector's `cards` filter takes `screen_step` (true, by `where`, by `kind`) and every row and card read carries it. A Screen steps window command (⌥⇧⌘S, and Talon's "screen steps") pages the stack through only the marked cards, by where, then tasks they unblock, then age; Escape returns to the full stack. The served card authoring text tells every author to mark such a card. General's "Show screen steps" (`screenSteps`, the `screen-steps` settings row written only while off) is on by default.

A step also says whether it needs real mouse or keyboard input on its screen (`input`: `pointer` or `none`, required of an author; the host marks a terminal step `pointer` and a hand-off, a site step and a Secrets card `none`). The screen lock (`fork_screenLock.ts`) is kept by the first mate's computer: at each place the task holding it keeps it while any of its open `pointer` steps there is not put aside, and then the oldest such step left takes it for its task; the first mate's computer marks every other task's `pointer` step there with `waitsFor`, the holding card's id, on the cards it sends its windows, and each window holds a marked step back while Show screen steps is on; a crewmate whose card waits is told so in its emit answer. A computer is one screen under any of its names: the computer list's name, its own name or its id. Command search says a waiting card waits for that computer's screen, and the connector's card rows, search rows and reads carry `waits_for`, the holding card's id, except for a client of one project. A desktop or home that lists `card-screen-step` but not `card-screen-step-input` gets the step without `input` or `waitsFor`.

## Why

The captain's FORK-1511 plan: a queue for the cards that need their hands on a screen, handled one at a time with an interactive agent beside them. FORK-1935, the captain's words: only point-and-click tasks take a screen lock before the captain is asked for a go, so no two of them overlap.

## Where it lives

src/shared (screenStep, screenLock, cards, cardSearch, workCards), src/core/orchestrator (screenStepMark, screenLockWords, cardEvidence, crewmateCards, cardSearch, cardService, endedCards), src/core/fork_homeScreenSteps.ts, src/core/helper/toolCallbacks.ts, src/core/storage (cardStore, cardFilter, cardSelection, cardMigrations), src/core/pi/cardTool.ts, src/core/prompts/cardContract.ts, src/core/connector, src/core/connection, src/main/ipc/index.ts (a pane address opens only on a Mac), src/renderer (app/screenSteps, app/predictedCards, app/store, app/cardSearchRows, cards/ScreenStepMark, design/cards/ResponseCard, settings/ScreenStepsRow), talon/fork_infinitary_screen_steps.talon, docs

## Checked against upstream

Upstream main's cards carry no step marking, no `screen_step` filter and no queue command.

## For the merge

Keep. Upstream files hold small hooks: `CardEvidence.stamp` calls `withScreenStep`, `ResponseCard` takes a `screenStep` prop, `StackedCard` draws the tag and strip, `stackActions.holdOf` calls `fork_screenSteps.ts` (the queue's hold and `screenLockHolds`), store.ts hands its `inQueueOrder`, `leaveWhenEmpty` and `noteScreenLocks` to `predictionSlice` for `applyCards` in predictedCards.ts (which cannot import that file without loading the store first), `EndedCards.stack` passes the stack the views draw through a marks function that `CardService` gives it as `withScreenWaits` (`fork_screenLockWords.ts`), `inf:app:open-external` also lets a System Settings pane through on a Mac, `CrewmateCards`' emit answer appends `screenWaitWords`, `legacyCardSnapshot` and the view's `inf:cards:search` answer (`deviceRequest.ts`) pass the step through `fork_screenStepInput.ts`, as does the work side's `inf:work:card` (`toolCallbacks.ts`), `cardSearchRows` words a waiting card with `screenLockWords`, the connector's `cardSummary`, `cardDetail` and `searchedCards` take a waiting card's holder from the host's `screenWaits`, which `homeConnector.ts` passes, and `services.ts` builds `screenStepComputers` with `homeScreenStepComputers` (`fork_homeScreenSteps.ts`), which keeps the lock, and hands the connector `screenWaits`.
