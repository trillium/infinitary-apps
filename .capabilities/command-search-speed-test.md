# A speed test for command search

- Status: kept (compared with upstream release v0.8.25 5a1e12f1d)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream times command search itself
- Forwarded: no
- Present in the tree: `tests/e2e/fork_command-search-speed.spec.ts`

## What

A journey opens command search (Cmd-K) in the built app on a home of 213 open cards, 44 projects and 600 open tasks, types a word one letter at a time and steps down the list, five rounds over. For each press it reads the window's own work up to the frame that shows it, the time on the clock to that frame, and the work once the window is at rest. Every run prints them and keeps each press in `command-search-speed.json`; a perf run (`INFINITARY_PERF_BUDGETS=1`) holds the work of each press under one frame, 17 ms.

## Why

The maintainer finds command search very slow and asked for a test, not a measurement by hand, so that a fix can be shown to work. The work is processor time rather than time on the clock, so it repeats on a busy computer.

Three runs on a busy Mac Studio (M1 Ultra) at f60bc12a7 agreed. The first letter, which lists 369 rows, costs 22 to 28 ms of work at its median and 45 ms at most. The first opening after a launch costs 28 to 31 ms and a later one 13 to 22 ms, and the panel's entrance ends 213 to 222 ms after the key at its median, 200 ms of it the design's `--dur-quick`. A later letter costs about 6 ms and an arrow key about 3 ms, so those already fit a frame. A throwaway build that drew only the rows near the chosen one brought the first letter to 7 ms at its median and 12 ms at most, and a later opening to 8 ms.

## Where it lives

tests/e2e/fork_command-search-speed.spec.ts, tests/e2e/fork_desktop-suites.ts (its line in the serial lane), release-notes/changes/fork_command-search-speed-test.json

## Checked against upstream

Upstream v0.8.25 times typing in the message box and scrolling the Tasks list (`tests/e2e/latency.check.spec.ts`), never command search.

## For the merge

Keep; it edits no upstream file. It reads `data-command-search`, `data-command-card` and `aria-selected` from CommandSearch.tsx, and `prose` from upstream's tests/e2e/captainSizedRecord.ts.
