# An upstream release the fork squashed in lists its own changes on What's new

- Status: kept (compared with upstream main 08af4d127 and release v0.8.20 205dcebba)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

The release notes credit each note to the commit that added it. For a release whose source commit the checkout's history does not hold, such as an upstream release the fork took in as one squashed commit, `scripts/release-notes.ts` reads that commit from the release's own history (`addedIn`) instead of the checkout's. So the docs site's What's new lists each upstream release's own changes under it, and the fork's release lists only what the fork adds over the upstream release it stands on. A release the checkout's history holds, as every release of upstream's own checkout does, reads as before.

What's new reads a release from its tag, so this holds once the fork's repository has upstream's release tags; `upstream-sync.md` says to push each one when its merge lands.

## Why

The fork lands upstream merges as squashes, so the commit that added an upstream note to the fork is the squash, which no upstream release holds. Upstream 0.8.18, 0.8.19 and 0.8.20 listed no changes, and the fork's release listed 953, nearly all of them upstream's.

## Where it lives

scripts/release-notes.ts (`Repo.addedIn`, `derive`), docs/release-notes.md ("The ledger"), docs/docs-site.md ("Generated pages"), tests/release-notes.test.ts ("an upstream release a fork took in as one squashed commit"), upstream-sync.md

## Checked against upstream

Upstream main 08af4d127 and v0.8.20 read every note's adding commit in the checkout's own history alone (`addedBy`), which is right for upstream, whose releases are all in its own history.

## For the merge

Keep `addedIn` and the branch in `derive` that uses it for a release outside the checkout's history. If upstream reworks `addedBy`, give it the same tip argument.
