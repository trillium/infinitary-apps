# The load line recovers from a failed save or unreadable holds file

- Status: kept (compared with upstream main 8bc38014de)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

When the load line cannot save its holds, or cannot read its holds file at start, it refuses claims and the listing only until its next check, claim or listing finds the folder or file working. It logs the first cause once, retries by writing the holds it has or reading the file again, and drops the refusal once that works. A file that exists but cannot be read is never treated as empty or written over.

## Why

One failed save, such as a nearly full disk, refused every run on a computer until Infinitary restarted, though the disk had recovered. Upstream's `LoadLine` has the same sticky failure; a smaller fix for the save case alone is upstream's closed pull request 2330.

## Where it lives

src/core/placed/loadLine.ts, src/core/placed/loadLine.test.ts, docs/heavy-runs.md

## Checked against upstream

Upstream main 8bc38014de sets its failure once and never clears it.

## For the merge

Keep until upstream clears the failure itself; drop the fork's `recover()` then.
