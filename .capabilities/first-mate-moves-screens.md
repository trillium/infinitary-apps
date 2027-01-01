# The first mate opens, reads and scrolls what any screen shows

- Status: kept (upstream has no screens, web view or connector)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `src/shared/fork_screenActions.ts` `src/shared/channels/fork_screenMoveChannels.ts` `src/core/fork_screenMoveChannels.ts` `src/core/pi/fork_screenReads.ts` `src/core/dispatcher/catalogDispatch.ts` `src/core/connector/fork_adminControls.ts` `src/renderer/src/settings/ConnectorsSection.tsx` `docs/screens.md`

## What

The first mate lists the screens (`app_state` read `screens`), reads one's place (read `screen-place`, with `headings`), and opens a card or a task's record on one (`screen-show`, with tab, pin and a point) or scrolls it smoothly (`screen-scroll`), so the captain's "show me FORK-1804 on the MacBook" works by typing or voice with no connected program. The moves are the window runs a connected program's `show` and `scroll` make, named "first mate", under the same Settings switch (Let programs move what your screens show); a place read is not governed by it. Each leaves the catalog's one feed line and operation as the first mate's, and a pin it holds reads "first mate". The action lines' words tell it to use them when the captain asks to see something or to be pointed at part of a card, and to say in its reply what it moved. Contract: three core channels, `inf:screens:show`, `inf:screens:scroll` and `inf:screens:place`, under change `screen-moves`.

## Why

The captain asked for an agent to be able to point at things on any screen, and for "show me" to work without a connected program.

## Where it lives

src/shared/fork_screenActions.ts, src/shared/fork_screenMoves.ts, src/shared/channels/fork_screenMoveChannels.ts, src/core/fork_screenMoveChannels.ts, src/core/pi/fork_screenReads.ts, src/core/dispatcher.ts (one changed line that passes the window run to `forkHandlers`), src/core/dispatcher/fork_handlers.ts (the move channels), src/core/dispatcher/fork_catalogDispatch.ts (the refusal, the words-press run and the move's feed line), src/core/pi/fork_appReads.ts, src/shared/fork_actions.ts, scripts/fork_homeOnlyLedger.ts, src/renderer/src/settings/fork_switchRow.css, docs/screens.md, docs/keyboard.md ("Never the crew's")

## Checked against upstream

Upstream has no connector, screens or web view, so nothing there replaces it.

## For the merge

Keep. It rides on screen-moves.md.
