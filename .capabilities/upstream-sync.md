# Upstream commit the fork carries

Upstream commit: `7fdd090c221615d6bb16fc8f8e7b7f60e6698de7`

The fork lands upstream merges as a squash, which leaves git with no record of what upstream state the fork holds, so the next merge would name an old base and conflict across hundreds of files. This file records the upstream commit whose content the fork's main carries after the last merge.

At the next upstream merge, before merging upstream main:

1. `git fetch upstream`
2. `git merge -s ours <the commit above>` records it as already carried and changes no file.
3. `git merge upstream/main` then has that commit as its base, so only real conflicts remain.

When a merge lands, replace the hash above with the upstream commit it merged, in the same change. If the fork's catch-up is itself a squash, the squash commit needs naming in an entry's Commits line in a follow-up that touches only this folder.
