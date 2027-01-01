# More room for maximized cards

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `26152f439` `f5b4a2917` `d8151a3ea` `7f4905566` `e50d1eeb2`
- Upstream change: none
- Present in the tree: `src/renderer/src/app/stage/fork_readingRoom.ts` `tests/browser/fork_card-reading-room.test.tsx`

## What

As a maximized card scrolls down, its title scrolls off with the words and the top bar, the card's top row, its fact strip and the page arrows step aside; scrolling up brings them back. `appearance.cardsRoom` (on by default), the commands `cards.room` and `cards.bars`, neither with a key.

## Why

A person who works by voice needs as much of the screen as the words can have.

## Where it lives

src/renderer/src/app/stage (fork_readingRoom.ts, fork_readingRoom.css, CardLayer, StackedCard), src/renderer/src/design/cards/ResponseCard.tsx (`titleScrolls`), src/renderer/src/cards (PastCard, RecordPaneChrome, SurfaceReveal, cardFind, cardMaximize, PrototypeBody, RevisionNavigation), src/renderer/src/app (appearance, shellCommands, commandRefusals), the `cards-room` contract change and settings row, src/main/windowControls.ts, docs/renderer.md ("More room for cards")

## Checked against upstream

Upstream v0.8.20 has no such setting. Upstream issue 842 asks for less empty space around maximized cards and has no plan or change.

## For the merge

Keep. The behavior is in the fork's own fork_readingRoom.ts; upstream files carry small hooks. Upstream v0.8.24's `useCardReadingPlace` scrolls a body whose head changed height. Its `headHeight` adds the fork's `headElsewhere` (fork_scrollLead.ts): the rows the bars took, or the words would move twice as the bars leave, and the title lines inside the body, or a revision's new line would move the words.
