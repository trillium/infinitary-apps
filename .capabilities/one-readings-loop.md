# One loop for the computers' readings, and a limit on what waits for a web view page

- Status: partly superseded (compared with upstream release v0.8.20 205dcebba and upstream main a5f3b9c006)
- Commits: `910c876aa` `b05e75d48`
- Upstream change: `e8824c959`
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

The feed that reads every computer's processor and memory runs one two-second loop, however many heavy runs come and go. A task change heard while a round is running joins that round; before this it started a second loop that nothing stopped, so each heavy run that started or ended inside a round left one more for as long as the app ran.

The web view drops a page once more than 32 MiB of pushes wait for it, answers not counted, and the page reloads when it is back. Before this, what a page in a sleeping computer or a frozen tab did not read waited in the host's process without a limit.

## Why

After about a day of heavy runs the home sent each window about 500 copies of the readings a second. With a page that had stopped reading, that filled gigabytes in two minutes, and clearing them held the home's main thread for minutes, which dropped every computer that runs work.

## Where it lives

src/core/placed/computerResourceFeed.ts (`ticking`, `looping`), src/main/webView/webView.ts (`MAX_WAITING_BYTES`), docs/helper.md, docs/web-view.md, and the tests beside both files

## Checked against upstream

Upstream's e8824c959 (in main, after v0.8.19) ends the same extra loops by setting the next round's timer before the round runs; the fork carries its tests (computerResourceFeed.rounds.test.ts) and they pass on the fork's order. Upstream's 53475b953 (in v0.8.20) samples only while crew work runs or a screen asks (`crewAtWork`) and leaves the loop's start and its timer's order as they were, so the fork's `looping` guard stands. Upstream has no web view, so nothing there limits what waits for a page.

## For the merge

Keep the web view's limit. In computerResourceFeed.ts, keep every start of the loop behind `looping` and the timer set after `refresh`: set before it, the timer finds every computer a moment short of due and reads each only every other round. Take upstream's order once it reads each computer every round.
