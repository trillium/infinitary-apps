# A busy connection keeps up, and a cut send says it may have arrived

- Status: partly superseded (compared with upstream release v0.8.25 5a1e12f1d)
- Commits: `cf8652526` `cf2be7502`
- Upstream change: `fd5fcf102` `7485b56d6` `6acdb7914`
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/connection/sentTally.ts` `src/core/connection/connection.sent.test.ts` `tests/fork_phone-hello-changes.test.ts`
- Absent from the tree: `src/shared/contract-changes/card-deltas.md` `src/core/connection/fork_browserWholeCards.test.ts`

## What

The answer to a message goes ahead of queued pushes, while a card press's answer still waits behind them on a device that reads no answer between parts. The home counts what it wrote to each device by kind of frame, so a cut for being behind names what filled the link. A send cut on its way says the message may have arrived and asks to check the conversation.

Sending only the cards that changed is upstream's since v0.8.25 (`cards-delta`, 6acdb7914), on the phones and the browser page too, so the fork's own `card-deltas` is gone. A window from before this merge lists only the fork's name and is sent every list whole.

## Why

On a busy link the pong waited behind a long queue of pushes, so the controlling window cut a connection that was still carrying data, and a message it had sent read as failed when it had arrived.

## Where it lives

src/core/connection/connection.ts (the cut line), src/core/connection/deviceRequest.ts and src/core/connection/outbox.ts (`change-result`), src/core/connection/sentTally.ts, src/core/devices/homeLink.ts (`MID_REQUEST_REFUSAL`), src/renderer/src/app/composer.ts and src/shared/composer.ts (`composerMaybeSent`), docs/connection.md ("Pacing and liveness") and docs/view.md.

## Checked against upstream

Upstream has the device count any byte its socket reads as hearing the home (`wire.bytesRead` in homeLink.ts, fd5fcf102), its cut as behind names what waited in the outbox by kind (`behindWords`, 7485b56d6), and v0.8.25 sends changed cards alone (`CardDeltas`, 6acdb7914) and lets a click's short answer go between another frame's parts (`click`). It has no tally of what was written, no order by kind of change for an answer that is no click, and no notice for a cut send.

## For the merge

Keep the answer ordering, the tally and the notice; the liveness check, the changed cards and a click's answer are upstream's. In outbox.ts an answer is `result`, `change-result` or `click` (`isAnswer`): a change's answer passes pushes, never a click's. In homeLink.ts, upstream's `LostAnswerError` carries the fork's `MID_REQUEST_REFUSAL` words. The cut as behind writes one line: upstream's words, then `; written so far:` and the fork's tally, which connection.sent.test.ts reads. homeLink.test.ts's silent-link test makes the device's pings go nowhere, since a pong's bytes count as heard; its card change cases read upstream's `cards-delta` from a real home and link. ReadOnlySession.swift holds the iPhone's list in `helloChanges`, where upstream writes it inside the hello, so a name upstream adds or keeps there is carried over by hand; the v0.8.25 merge dropped `cardsDelta` that way, and tests/fork_phone-hello-changes.test.ts fails without it.
