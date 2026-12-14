# Upstream commit the fork carries

Upstream commit: `3941e74d6a48f0a84fdcaa4707f440fe7cf3f9cb`

The fork lands upstream merges as a squash, which leaves git with no record of what upstream state the fork holds, so the next merge would name an old base and conflict across hundreds of files. This file records the upstream commit whose content the fork's main carries after the last merge.

At the next upstream merge, before merging upstream main:

1. `git fetch upstream`
2. `git merge -s ours <the commit above>` records it as already carried and changes no file.
3. `git merge upstream/main` then has that commit as its base, so only real conflicts remain.

When a merge lands, replace the hash above with the upstream commit it merged, in the same change. A squash leaves this branch's own commits unreachable from main, so right after a merge lands, a follow-up that touches only this folder and adds its own release-notes exclusion replaces the hashes the catch-up entry (upstream-catch-up-fixups.md) names from the merged branch with the squash commit's hash, and verify.sh then passes again. Until it is made, verify.sh at main reports those hashes and the squash commit.
