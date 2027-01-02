# Messages wait while the first mate condenses

- Status: kept (compared with upstream release v0.8.20 205dcebba and upstream main a5f3b9c006, which steer a message into a condensing conversation)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: temporary
- Remove when: upstream holds messages during a condense itself
- Forwarded: no
- Present in the tree: `src/core/orchestrator/fork_foldHold.ts` `src/core/orchestrator/fork_foldHold.test.ts` `src/shared/fork_holdDuringCondenseActions.ts` `tests/e2e/fork_condenseStub.ts` `tests/e2e/fork_hold-during-condense.spec.ts`

## What

From a condense's start to its end, a new captain message is parked on the inbox instead of steered in, and the lane does not drain, so app lines with a context block wait too. When it ends, the waiting messages go into the running turn as one input with one context block, or start the next turn together. Each shows as waiting and can be taken back, however old. A failed condense releases them, and a restart in the middle loses none. Settings > General has a switch, Hold messages during a condense, on by default.

When the conversation is full instead (the client's `prompt_too_long`, `blocking_limit` or `rapid_refill_breaker` stop, all typed as a context overflow), the existing recovery opens one fresh conversation and serves the waiting messages at once. While the switch is on, the message's reply line says it is queued and goes in again by itself (the feed's line and a second overflow still say the app tries again on its own), and comes down when the fresh conversation takes the message, with the same `waiting` mark; `src/shared/plainProblem.ts` (`queued`), `firstmateTurn.ts` (`failureFacts`). The type of the stop was read from the client library's own `TerminalReason` type.

## Why

The maintainer asked to queue new messages while the conversation is full. Each message steered into a condensing conversation carried its own context block, so a few of them added far more than the words.

## Where it lives

src/core/orchestrator/fork_foldHold.ts, src/shared/fork_holdDuringCondenseActions.ts, src/shared/contract-changes/hold-during-condense.md, docs/inbox.md ("Held during a condense"), tests/e2e/fork_hold-during-condense.spec.ts

It edits files shared with upstream: src/core/orchestrator/firstmateAgent.ts (`heldForFold`, `carryHeld`, `requeueHeld`), firstmateTurn.ts (`failureFacts`), src/shared/plainProblem.ts (`queued`), src/shared/i18n/messages/en/feed.json, firstmateSteers.ts (`steerRows`, batched redelivery, `HeldSteer.steers`), firstmateOwnTurns.ts (a held batch read or handed back), firstmateSessionEvents.ts, firstmateLane.ts, takeBack.ts (`TakeBackHost.waiting`), src/shared/lastTurn.ts and events.ts (`waiting`), src/shared/homeTakes.ts, the readers that wait past a waiting line (src/core/call/calls.ts, src/core/connector/connectorTools.ts and talkTool.ts, src/core/axi/captainCommands.ts, src/renderer/src/app/answerCard.ts), src/core/storage/askStore.ts, src/core/storage/settingsStore.ts, src/core/dispatcher.ts, src/preload/fork_api.ts, src/shared/fork_windowApi.ts, src/renderer/src/app/ConversationCard.tsx, LastTurn.tsx, composer.ts, store.ts, takeBack.ts and src/renderer/src/settings/GeneralTab.tsx.

## Checked against upstream

Upstream main a5f3b9c006 and release v0.8.20 steer a message into the running turn whether or not the conversation is condensing.

## For the merge

If upstream holds messages during a condense itself, drop this entry's hooks for upstream's and keep the switch only if upstream has none.
