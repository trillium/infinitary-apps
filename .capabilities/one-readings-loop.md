# One loop for the computers' readings, and a limit on what waits for a web view page

- Status: kept (compared with upstream main 706e9a6e1)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

The feed that reads every computer's processor and memory runs one two-second loop, however many heavy runs come and go. A task change heard while a round is running joins that round; before this it started a second loop that nothing stopped, so each heavy run that started or ended inside a round left one more for as long as the app ran.

The web view drops a page once more than 32 MiB of pushes wait for it, answers not counted, and the page reloads when it is back. Before this, what a page in a sleeping computer or a frozen tab did not read waited in the host's process without a limit.

## Why

After about a day of heavy runs the home sent each window about 500 copies of the readings a second. With a page that had stopped reading, that filled gigabytes in two minutes, and clearing them held the home's main thread for minutes, which dropped every computer that runs work.

## Where it lives

src/core/placed/computerResourceFeed.ts (`ticking`, `looping`), src/main/webView/webView.ts (`MAX_WAITING_BYTES`), docs/helper.md, docs/web-view.md, and the tests beside both files

## Checked against upstream

Upstream main 706e9a6e1 has the fork's earlier computerResourceFeed.ts unchanged, so it starts the extra loops too, and it has no web view.

## For the merge

Keep. In computerResourceFeed.ts, keep every start of the loop behind `looping`, and the timer set after `refresh`, through any change upstream makes to the feed.
