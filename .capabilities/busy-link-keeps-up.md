# A busy connection keeps up, and a cut send says it may have arrived

- Status: partly superseded (compared with upstream release v0.8.20 205dcebba)
- Commits: `cf8652526` `cf2be7502`
- Upstream change: `fd5fcf102` `7485b56d6`
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/connection/cardDeltas.ts` `src/core/connection/sentTally.ts` `src/shared/contract-changes/card-deltas.md` `src/core/connection/cardDeltas.test.ts` `src/core/connection/connection.sent.test.ts` `src/core/connection/fork_browserWholeCards.test.ts`

## What

A computer controlling another hears it as alive while any data arrives, not only its pong. Card changes cross the connection as only the cards that changed (`card-deltas`), and a whole list follows when a change cannot be applied. A paired browser, whose page turns no delta back, is sent every list whole, as a phone is. The answer to a message goes ahead of queued pushes, while a card press's answer still waits behind them. The home counts what it wrote to each device by kind of frame, so a cut for being behind names what filled the link. A send cut on its way says the message may have arrived and asks to check the conversation.

## Why

On a busy link the pong waited behind a long queue of pushes, so the controlling window cut a connection that was still carrying data, and a message it had sent read as failed when it had arrived.

## Where it lives

src/core/connection/cardDeltas.ts (`CardsWritten` on the home, `CardsHeld` on the device), src/core/connection/connection.ts (`cardsAsDelta`, `cardsAsWhole`, the cut line), src/core/connection/deviceRequest.ts (`change-result`), src/core/connection/outbox.ts, src/core/connection/sentTally.ts, src/core/devices/homeLink.ts (the delta made whole), src/shared/connection.ts (`CARDS_DELTA_CHANNEL`), src/shared/contract-changes/card-deltas.md, src/renderer/src/app/composer.ts and src/shared/composer.ts (`composerMaybeSent`), tests/helpers/connectionClient.ts and tests/helpers/homeLinkHarness.ts, docs/connection.md ("Pacing and liveness", card deltas) and docs/view.md.

## Checked against upstream

Upstream's v0.8.20 has the device count any byte its socket reads as hearing the home (`wire.bytesRead` in homeLink.ts, fd5fcf102), which replaces the fork's rule that any frame counts. Its cut as behind names what waited in the outbox by kind (`behindWords`, 7485b56d6), beside the fork's tally of what was written. It has no card deltas, no answer ordering by kind of change and no notice for a cut send.

## For the merge

Keep the card deltas, the answer ordering, the tally and the notice; the device's liveness check is upstream's. In homeLink.ts, upstream's `LostAnswerError` carries the fork's `MID_REQUEST_REFUSAL` words. Upstream main's 6acdb7914 sends card changes under a change of its own (`cards-delta`), which its browser page reads too: take it in place of the fork's card deltas and drop `readsCardDeltas` and its browser exemption with them. The cut as behind writes one line: upstream's words, then `; written so far:` and the fork's tally, which connection.sent.test.ts reads. homeLink.test.ts's silent-link test makes the device's pings go nowhere, since a pong's bytes count as heard. tests/helpers/connectionClient.ts makes a delta whole again as a device does, so an upstream test that reads two card lists in a row through it reads whole ones.
