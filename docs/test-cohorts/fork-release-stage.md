# The fork release stage reader

`tests/fork_release-stage.test.ts` keeps vitest's 5 s default (about 2 s on a Mac).
It is an integration test: it runs the sqlite3 command and node on a scratch home database that holds the project map rows, as `scripts/fork_release-stage.ts` reads them for a fork release's title.
