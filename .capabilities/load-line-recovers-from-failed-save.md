# The load line recovers from a failed save or unreadable holds file

- Status: partly superseded (upstream v0.8.22 retries a failed save itself; the fork keeps the reread of an unreadable holds file)
- Commits: `2b3b2ea0f` `af18e8282`
- Upstream change: upstream v0.8.22 `58944c7bd`, its issue 1536 (a failed save clears at the first save that lands)
- Lifetime: temporary
- Remove when: upstream rereads an unreadable holds file itself; drop the fork's `reread()` then.
- Forwarded: no

## What

When the load line cannot save its holds, or cannot read its holds file at start, it refuses claims and the listing only until its next check, claim or listing finds the folder or file working. It logs the first cause once, retries by writing the holds it has or reading the file again, and drops the refusal once that works. A file that exists but cannot be read is never treated as empty or written over.

## Why

One failed save, such as a nearly full disk, refused every run on a computer until Infinitary restarted, though the disk had recovered. Upstream's `LoadLine` has the same sticky failure; a smaller fix for the save case alone is upstream's closed pull request 2330.

## Where it lives

src/core/placed/loadLine.ts, src/core/placed/loadLine.test.ts, docs/heavy-runs.md

## Checked against upstream

Upstream main 8bc38014de sets its failure once and never clears it.

## For the merge

Upstream v0.8.22 clears a failed save itself (`recover()` in loadLine.ts is now upstream's). Keep `reread()` and its one call in `recover()` until upstream rereads an unreadable file.
