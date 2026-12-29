# Going back from a run from source deletes the record files first

- Status: kept (compared with upstream main 529cddca9 and release v0.8.17 df7f49162)
- Commits: `b5b735636` `be23ad908` `579cb38d7`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A run from source keeps a copy of the saved record before it changes how the record is saved (upstream's feature). The terminal line saying how to go back to that copy names every record file to delete from the data folder first: the record's and the knowledge collection's databases with their write-ahead logs and shared-memory files, and the format marker. Only then does it say to copy the kept files back, so the folder ends holding exactly the copy's record files.

## Why

Upstream's line says only to copy the kept files back. A later run's leftover write-ahead log would then be applied to the older database, and a knowledge database or format marker the copy lacks, because the folder had none when the copy was made, would stay behind in a newer format the installed app refuses.

## Where it lives

src/core/storage/sourceRunCopy.ts (SOURCE_RUN_RECORD_FILES), src/main/app.ts (the [data folder] line), src/core/storage/sourceRunCopy.test.ts, docs/saved-data-compatibility.md ("A run from source")

## Checked against upstream

Upstream main 529cddca9 and v0.8.17 print the copy-only line, and their sourceRunCopy.ts names no files to delete.

## For the merge

Keep. The line sits in upstream's src/main/app.ts, which changes often, and the list beside upstream's SOURCE_RUN_COPY_FILES.
