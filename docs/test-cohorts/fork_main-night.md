# The fork's nightly main check

`tests/fork_main-night.test.ts` keeps vitest's 5 s default (Mac slowest case 0.4 s).
It runs the night's own shell script in bash over a stand-in `gh`, with real jq, and the journeys workflow's request check in this checkout's git.
