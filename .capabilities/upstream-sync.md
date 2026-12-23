# Upstream commit the fork carries

Upstream commit: `205dcebba1581a0c8c33ae25cede2ed8986b27fc`

The fork lands upstream merges as a squash, which leaves git with no record of what upstream state the fork holds, so the next merge would name an old base and conflict across hundreds of files. This file records the upstream commit whose content the fork's main carries after the last merge.

At the next upstream merge, before merging upstream main:

1. `git fetch upstream`
2. `git merge -s ours <the commit above>` records it as already carried and changes no file.
3. `git merge upstream/main` then has that commit as its base, so only real conflicts remain.
4. `node scripts/refresh-english-only.ts upstream/main` rewrites the fork's English-only lists before the generators run, so the message check lets a language lack only what the fork has and upstream does not. The merge helper (merge/README.md) runs it itself.
5. `node scripts/refresh-upstream-files.ts upstream/main` rewrites the list of upstream's code files, which the size check leaves alone (`docs/testing.md`, "The size check"). The merge helper runs it too. The list names the upstream commit it was read at, and `tests/upstream-files.test.ts` fails until the hash above names the same one.
6. `node scripts/refresh-upstream-release.ts upstream/main` rewrites the upstream release the fork's phone builds take as their version and Home Screen name (`ios/Infinitary/UpstreamRelease.xcconfig`; `docs/ios.md`, "The release a fork phone build names") from the newest stable release tag that commit holds, so it needs upstream's tags. The merge helper runs it too. The record names the upstream commit it was read at, and `tests/upstream-release.test.ts` fails until the hash above names the same one.
7. Read the fork's Actions settings for each workflow fork-skips-upstream-ci.md names as disabled, `check-images.yml` included (`GET repos/trillium/infinitary-apps/actions/workflows/check-images.yml`): each reads `disabled_manually`. One that reads anything else is disabled (`PUT .../disable`) before the merge lands, since a workflow whose push trigger lists its own file, as `check-images.yml`'s does, starts a run on the merge's push. If the merge landed first, disable it as soon as the file is on main and cancel the run that push started.

When a merge lands, replace the hash above with the upstream commit it merged, in the same change. A squash leaves the merge branch's own commits unreachable from main, so before it lands, take those hashes off the catch-up entry's (upstream-catch-up-fixups.md) Commits line and end that line with `none yet (named once it lands on the fork's main)`. The run on main then names the squash commit there (README.md, "Keeping it current"), and verify.sh passes again.

When the merge took in an upstream release, push that release's tag to the fork once the merge lands, with any earlier upstream release tag the fork lacks, as in `git push origin v0.8.20`. The squash leaves the release's commits out of main's history, so What's new lists the release's own changes only from its tag (upstream-releases-credit-their-own-notes.md).
