# Cards name the screen step they need, and the window pages through them

- Status: kept (compared with upstream main e018d3cd81 as merged in v0.8.20; upstream has no screen step on a card)
- Commits: `1e94c3015` `5a4d706a5`
- Upstream change: none
- Present in the tree: `src/shared/fork_screenStep.ts` `src/core/orchestrator/fork_screenStepMark.ts` `src/renderer/src/app/fork_screenSteps.ts` `src/renderer/src/cards/fork_ScreenStepMark.tsx` `docs/card-authoring.md` `src/shared/contract-changes/card-screen-step.md`

## What

`emit_card` takes an optional typed `screen_step` (`where`, `kind`, `open`, `why_only_you`), kept as `Card.screenStep` in the `cards.screen_step_json` column. The host sets it itself from typed facts: a browser hand-off card, a Secrets keep or bring card at the first mate's computer, and a required step with a terminal command or a site. The card head shows "Screen step · <where>" in every catalog language, the strip under the body says why only the captain can and links the page, the System Settings pane (on a Mac's window only) or the command. The connector's `cards` filter takes `screen_step` (true, by `where`, by `kind`) and every row and card read carries it. A Screen steps window command (⌥⇧⌘S, and Talon's "screen steps") pages the stack through only the marked cards, by where, then tasks they unblock, then age; Escape returns to the full stack. The served card authoring text tells every author to mark such a card. General's "Show screen steps" (`screenSteps`, the `screen-steps` settings row written only while off) is on by default.

## Why

The captain's FORK-1511 plan: a queue for the cards that need their hands on a screen, handled one at a time with an interactive agent beside them.

## Where it lives

src/shared (screenStep, cards, cardSearch, workCards), src/core/orchestrator (screenStepMark, cardEvidence, crewmateCards, cardSearch), src/core/storage (cardStore, cardFilter, cardSelection, cardMigrations), src/core/pi/cardTool.ts, src/core/prompts/cardContract.ts, src/core/connector, src/core/connection, src/main/ipc/index.ts (a pane address opens only on a Mac), src/renderer (app/screenSteps, app/predictedCards, app/store, cards/ScreenStepMark, design/cards/ResponseCard, settings/ScreenStepsRow), talon/fork_infinitary_screen_steps.talon, docs

## Checked against upstream

Upstream main's cards carry no step marking, no `screen_step` filter and no queue command.

## For the merge

Keep. Upstream files hold small hooks: `CardEvidence.stamp` calls `withScreenStep`, `ResponseCard` takes a `screenStep` prop, `StackedCard` draws the tag and strip, `stackActions.holdOf` calls `fork_screenSteps.ts`, store.ts hands its `inQueueOrder` and `leaveWhenEmpty` to `predictionSlice` for `applyCards` in predictedCards.ts (which cannot import that file without loading the store first), and `inf:app:open-external` also lets a System Settings pane through on a Mac.
