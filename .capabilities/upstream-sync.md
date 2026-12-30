# Upstream commit the fork carries

Upstream commit: `6808758448a4e4342ae267bf86c25cc354e4fb0a`

The fork lands upstream merges as a real merge commit, never a squash, so git holds the upstream commit as an ancestor of main and the next merge starts from it. This file records that commit, which the fork's scripts read. Takes before v0.8.22 were squashes, which is why older notes say git names an old base.

At the next upstream merge, before merging upstream main:

1. `git fetch upstream`
2. `git merge -s ours <the commit above>` records it as already carried and changes no file.
3. `git merge upstream/main` then has that commit as its base, so only real conflicts remain.
4. `node scripts/refresh-english-only.ts upstream/main` rewrites the fork's English-only lists before the generators run, so the message check lets a language lack only what the fork has and upstream does not. The merge helper (merge/README.md) runs it itself.
5. `node scripts/refresh-upstream-files.ts upstream/main` rewrites the list of upstream's code files, which the size check leaves alone (`docs/testing.md`, "The size check"). The merge helper runs it too. The list names the upstream commit it was read at, and `tests/upstream-files.test.ts` fails until the hash above names the same one.
6. `node scripts/refresh-upstream-release.ts upstream/main` rewrites the upstream release the fork's phone builds take as their version and Home Screen name (`ios/Infinitary/UpstreamRelease.xcconfig`; `docs/ios.md`, "The release a fork phone build names") from the newest stable release tag that commit holds, so it needs upstream's tags. The merge helper runs it too. The record names the upstream commit it was read at, and `tests/upstream-release.test.ts` fails until the hash above names the same one.
7. Read the fork's Actions settings for each workflow fork-skips-upstream-ci.md names as disabled, `check-images.yml` included (`GET repos/trillium/infinitary-apps/actions/workflows/check-images.yml`): each reads `disabled_manually`. One that reads anything else is disabled (`PUT .../disable`) before the merge lands, since a workflow whose push trigger lists its own file, as `check-images.yml`'s does, starts a run on the merge's push. If the merge landed first, disable it as soon as the file is on main and cancel the run that push started.

When a merge lands, replace the hash above with the upstream commit it merged, in the same change. Land it with a merge commit: a squash or a rebase merge drops upstream's commit from main's history. The app's merge sends a squash whenever the repository allows one, so for that one merge set `allow_squash_merge` and `allow_rebase_merge` to false on trillium/infinitary-apps (`PATCH repos/trillium/infinitary-apps`), merge from the merge card, which then sends a merge commit, and set both back to true right after, also when the merge is refused or fails.