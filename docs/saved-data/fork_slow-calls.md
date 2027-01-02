# The setting and the files of slow calls

"Log slow calls" is one row of the settings table, `slow-calls`, a number of milliseconds or 0, absent until someone changes it (`src/core/storage/fork_slowCallLimit.ts`).
A build before it never reads the row, and a number this build does not offer reads as the default, 16.
The lines are plain text in `logs/slow-calls.log` and `logs/window-slow-calls.log`, each with one older file beside it, which nothing else reads back but the log page (`src/core/fork_slowCallLog.ts`).
Neither is a migration, and the format revision stays as it is.
