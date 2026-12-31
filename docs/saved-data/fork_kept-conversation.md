# A kept conversation's lines and switch

A crewmate's Claude session sidecar (`<id>.served.jsonl`,
`docs/claude-client.md`) may hold `kept` lines:
which guidance the conversation's crewmate knows,
and how many changes a kept conversation cannot live with the build that wrote the line carried (`src/core/storage/fork_keptRecord.ts`).
A build before conversations were kept reads the sidecar by each line's `kind` and passes over them, so it opens the same record and starts such a conversation over as it always did.
The switch "Update without stopping the crew" is one row of the settings table, `update-keeps-crew`, absent until someone turns it off or on (`src/core/storage/fork_updateKeepsCrew.ts`).
A build before it never reads the row.
Neither is a migration, and the format revision stays as it is.
