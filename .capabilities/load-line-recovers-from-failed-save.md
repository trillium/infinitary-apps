# The load line recovers from an unreadable holds file

- Status: partly superseded (compared with upstream release v0.8.23 6808758448)
- Replaces: `2b3b2ea0f` on the fork main, cut as `af18e8282` in the 0.8.22 rebuild
- Upstream change: upstream saves the holds again by itself after a failed save (src/core/placed/loadSaves.ts), so the fork no longer carries that half
- Lifetime: permanent
- Remove when: upstream reads the holds file again after it could not be read at the start
- Forwarded: no

## What

When the load line cannot read its holds file at start, it refuses claims and the listing only until its next check, claim or listing can read the file. It logs the cause once, never writes over a file it cannot read, and takes a file that has gone for empty.

## Why

Upstream refuses every heavy run on that computer until Infinitary restarts, even once the file can be read again.

## Where it lives

src/core/placed/loadLine.ts (`reread`, `restore`, `savedHolds`), src/core/placed/fork_loadLineReread.test.ts, docs/heavy-runs.md

## For the merge

Keep the two calls of `reread` in `recover` and `check`, and `restore` as the part of the open that a later read runs too.
