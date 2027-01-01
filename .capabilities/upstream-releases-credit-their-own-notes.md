# What's new lists each upstream release's own changes, and each fork build only the fork's

- Status: kept (compared with upstream main a66274774 and release v0.8.20 205dcebba)
- Commits: `fbcb951f4` `987068a3c` `e12e38271`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

The docs site's What's new lists each upstream release with the changes it made over the upstream release before it, and each fork build with only the notes the fork itself added since the fork build before it (the upstream release before it, for the first fork build).

- The release notes credit each note to the commit that added it. For a release whose source commit the checkout's history does not hold, such as an upstream release the fork took in as one squashed commit, `scripts/release-notes.ts` reads that commit in the release's own history (`addedIn`) instead of the checkout's. A release the checkout's history holds, as every release of upstream's own checkout does, reads as before.
- `scripts/fork-whats-new.ts` picks the release each stable counts from, passing over fork builds for an upstream release (`stableBefore`), and keeps of a fork build's notes only those `contents.mjs` lists as the fork's own (`forkOwnNotes`). So upstream changes an upstream merge brings in past the release a fork build stands on are listed under the upstream release that ships them, never under the fork build.
- What's new reads a release from its tag. The docs site's check fetches upstream's stable release tags, up to the release the fork carries (`ios/Infinitary/UpstreamRelease.xcconfig`), from upstream's public repository (`scripts/fetch-upstream-release-tags.ts`): only tags the checkout lacks, never moving one it has, and with the files' contents, since a fetch without them would send every lookup of an object the checkout lacks to upstream.
- A change to `scripts/fork-whats-new.ts` or `scripts/fetch-upstream-release-tags.ts` alone builds and checks the docs site, as a change to `scripts/docs-site-whats-new.ts` does: both are in docs-site.yml's pull request paths, which a pushed branch reaches through ci.yml and scripts/own-files-checks.ts, and in docs-site-publish.yml's push paths and `SITE_PATHS`, which upstream's tests keep equal to the check's.

## Why

Until v0.8.22 the fork landed upstream merges as squashes, so the commit that added an upstream note to the fork is the squash, which no upstream release holds, and the fork's history holds no upstream release past 0.8.16. Read from the fork's history alone, each upstream release from 0.8.17 on lists nearly none of its changes, and the fork build after it lists them all as the fork's.

## Where it lives

scripts/release-notes.ts (`Repo.addedIn`, `derive`), scripts/fork-whats-new.ts with its hook in scripts/docs-site-whats-new.ts (`stableReleases`), scripts/fetch-upstream-release-tags.ts with `releaseTagsToFetch` in scripts/upstream-release.ts and its hook in .github/workflows/docs-site.yml, both scripts in the path lists of .github/workflows/docs-site.yml and .github/workflows/docs-site-publish.yml, docs/release-notes.md ("The ledger"), docs/docs-site.md ("Generated pages", "The check"), tests/release-notes.test.ts ("What's new on a fork that takes upstream in as squashed commits"), tests/upstream-release.test.ts, tests/fork-docs-site-check.test.ts

## Checked against upstream

Upstream main a66274774 and v0.8.20 read every note's adding commit in the checkout's own history alone (`addedBy`) and count each stable from the stable before it, which is right for upstream: its releases are all in its own history, and it has no fork builds.

## For the merge

Keep `addedIn` and the branch in `derive` that uses it for a release outside the checkout's history; if upstream reworks `addedBy`, give it the same tip argument. Keep the two calls into `scripts/fork-whats-new.ts` in `stableReleases(root, reader)`, over upstream's `releaseReader` (upstream's "not in a stable yet" list reads those releases, so an upstream note that only a fork build holds is listed as in no stable release), and the step that runs `scripts/fetch-upstream-release-tags.ts` after setup-node in docs-site.yml. Keep both scripts in docs-site.yml's pull_request paths and in docs-site-publish.yml's push paths and `SITE_PATHS`, beside `scripts/docs-site-whats-new.ts`.
