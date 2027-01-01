# The reading of the fork's night

`tests/fork_main-night-result.integration.test.ts` keeps vitest's 5 s default (Mac 0.6 s for the whole file).
It runs real git:
one scratch history of main,
with a commit for each night and a merge between two of them,
made once for the file.
GitHub's answers are the recorded ones in `tests/fixtures/fork_main-night/record.json`.
