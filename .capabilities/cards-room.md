# More room for maximized cards

- Status: partly superseded (compared with upstream release v0.8.25 5a1e12f1d)
- Commits: `26152f439` `f5b4a2917` `d8151a3ea` `7f4905566` `e50d1eeb2`
- Upstream change: `6fb1b86ca`
- Present in the tree: `src/renderer/src/app/stage/fork_readingRoom.ts` `tests/browser/fork_card-reading-room.test.tsx`

## What

As a maximized card scrolls down, the top bar, the card's top row, its fact strip and the page arrows step aside; scrolling up brings them back. `appearance.cardsRoom` (on by default), the commands `cards.room` and `cards.bars`, neither with a key.

## Why

A person who works by voice needs as much of the screen as the words can have.

## Where it lives

src/renderer/src/app/stage (fork_readingRoom.ts, fork_readingRoom.css, CardLayer, StackedCard), src/renderer/src/cards (fork_barsHead.ts, PastCard, RecordPaneChrome, SurfaceReveal, cardFind, cardMaximize, cardReadingPlace, PrototypeBody), src/renderer/src/app (appearance, shellCommands, commandRefusals), the `cards-room` contract change and settings row, src/main/windowControls.ts, docs/renderer.md ("More room for cards")

## Checked against upstream

Since v0.8.25 (6fb1b86ca) every card's title scrolls with its words (`data-card-lead`, src/renderer/src/design/cards/cardLead.ts), which replaces the fork's `titleScrolls` and `data-card-scroll-lead`, and the head's line then names the card. Upstream has no setting that makes the bars step aside. Upstream issue 842 asks for less empty space around maximized cards and has no plan or change.

## For the merge

Keep. The behavior is in the fork's own fork_readingRoom.ts; upstream files carry small hooks. `headHeight` in upstream's cardReadingPlace.ts adds the fork's `barsHead` (fork_barsHead.ts): the rows the bars took, or the words would move twice as the bars leave. CardLayer.tsx takes the spacers out of the place it reads before Maximize or Restore, and cardMaximize.ts carries `columns` beside upstream's `lead`.
