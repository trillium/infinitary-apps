# A program opens, pins, reads and scrolls what any screen shows

- Status: kept (upstream has no screens, web view or connector)
- Commits: `203ba7953` `5d4e277aa` `69282a9b6` `4d5b12959` `b0939e3f0` `58c12903b`
- Upstream change: none
- Present in the tree: `src/shared/fork_screenMoves.ts` `src/renderer/src/app/fork_screenMoves.ts` `src/renderer/src/app/fork_screenPlace.ts` `src/renderer/src/app/fork_screenPin.ts` `src/core/connector/fork_screenMovesTool.ts` `src/core/axi/fork_screenCommands.ts` `docs/screens.md`

## What

Behind Settings, Integrations, Let programs move what your screens show (on by default, `moveOff: true` kept only while off; the person's typed words turn it, never a connected program's: an admin program's ask waits for the person's own press on a card), four moves reach any window or web view page by screen id, `browser`, a computer's name or `here`. `screens` rows gain `front`, `pinned` and `place` (top and bottom as fractions, at_end, the heading in view), `screen` keeps one row and `include.headings` lists headings with fraction and anchor. `show` opens a card or a task's record with a tab, optionally pinned against cards that hold their place and another program's show until the person's own key, click or tap, `place` reads the place, and `scroll` goes smoothly to a fraction, a heading, an anchor, top or end, opening closed sections, leaving space above and marking the target; a place change reports once the scroll rests. A watching page takes all four. `infinitary-axi screen list|show|place|scroll` is the terminal's. Contract change `screen-moves`.

Its journey (tests/e2e/fork_screen-moves.spec.ts) checks each scroll's own answer: on a computer so busy that the door cannot read which program asked within 5 seconds, the command refuses and sends nothing, and the card's old place would otherwise read as a scroll to the wrong point.

## Why

The captain wanted an agent to be able to point at stuff on any screen, including how far down a card is, and to smooth scroll to a point.

## Where it lives

src/shared/fork_screenMoves.ts, src/shared/screens.ts, src/shared/windowRun.ts, src/shared/wordsAuthority.ts (`WORDS_ABOUT_PROGRAMS`), src/shared/contract-changes/screen-moves.md, src/shared/channels/signIns.ts (`inf:connector:moves:get` and `:set`), src/shared/channels/cards.ts (`inf:screens:list`), src/core/devices/screens.ts, src/core/windowRunChannels.ts, src/core/connector/fork_screenMovesTool.ts, src/core/connector/screensTool.ts, src/core/connector/store.ts, src/core/axi/fork_screenCommands.ts, src/main/windowRuns.ts, src/renderer/src/app/fork_screenMoves.ts, src/renderer/src/app/fork_screenPlace.ts, src/renderer/src/app/fork_screenPin.ts, src/renderer/src/app/screenReport.ts, src/shared/plugins/fork_frameHeadings.ts (the page's headings: their reader, shape and messages), src/shared/plugins/frameFindScript.ts (headings in a find read, and a read that peeks), src/renderer/src/plugins/frames/fork_frameAsks.ts (a frame's numbered asks, which the card mini-map's reads use too), src/renderer/src/settings/fork_ConnectorMovesRow.tsx, docs/screens.md

## Checked against upstream

Upstream has no connector, screens or web view, so nothing there replaces it.

## For the merge

Keep. It rides on connector-screens.md and web-view-page-screens.md; the frame find read gained a `headings` field, which upstream's find reads ignore, and `readFind` a `peek`, which answers `headings-read` with the headings alone and leaves the page's finding as it is. Keep a place's read peeking: an ordinary find read takes the page's one finding from upstream's section moves and Find. A scroll to a heading while Find is open peeks too, and its `headings-read` names where the heading's words start (`open`), so the page opens the sections holding them (`postHeadings` in fork_frameHeadings.ts) without a mark.
