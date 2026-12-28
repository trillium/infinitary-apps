# A phone connection attempt closed during its upgrade answer still ends

- Status: kept (compared with upstream main 7fdd090c2)
- Commits: `ef7545c7d` `12dda1f6b`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `release-notes/changes/phone-close-during-upgrade.json`

## What

`PinnedTransport.close` on the iPhone and iPad no longer cancels a socket whose upgrade may be answering. Once the computer's pinned key has passed, a close waits for the socket's upgrade to open or fail and then ends the session, or ends it `PinnedTransport.closeGrace` (10 s) after the close when the upgrade is still unanswered. A close before the key passed ends the session at once, as before, and refuses the handshake that follows. `PhoneTailscaleTests.testCloseMeetingUpgradeAnswerEndsConnection` lands a close within 200 µs either side of the computer's upgrade answer, and the dial loser-close test waits for the loser's end as long as a close may take, instead of 3 seconds.

## Why

`testDialClosesLosingOpenedTransport` failed on a loaded Mac because the losing attempt's connection never ended, not because it ended late. When a cancel, of the session or of the socket alone, meets the socket's 101 answer, URLSession reports the socket cancelled and then opened, and its TCP connection stays open with no task to close it: lsof still showed it established a minute later. Landing a close near the answer left 15 to 34 connections of 300 open before the change and none after. In the app, the computer dropped such a connection after two heartbeats without a hello, so the phone held it until then.

## Where it lives

ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PinnedTransport.swift (`close`, `upgradeSettled`, `closeGrace`, the server trust challenge), ios/Infinitary/InfinitaryKit/Tests/InfinitaryKitTests/PhoneTailscaleTests.swift (`testCloseMeetingUpgradeAnswerEndsConnection`, `closeEnds`, `LocalPinnedWebSocketStub`'s held answers), docs/ios.md ("Reading and returning").

## Checked against upstream

Upstream main 7fdd090c2 closes with `session.invalidateAndCancel()` at once in PinnedTransport.swift, and its dial loser-close test waits 3 seconds.

## For the merge

Keep. If upstream changes `PinnedTransport.close` or the server trust challenge, keep the wait for an upgrade that may be answering and the refused handshake after an early close, and run `PhoneTailscaleTests`.
