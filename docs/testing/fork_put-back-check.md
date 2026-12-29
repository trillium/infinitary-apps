# The fork's put-back lines

`node scripts/fork_put_back_check.ts` runs in `pnpm check` and so in `pnpm check:changed` and the branch check:
a line upstream took out of a file between the upstream commit the fork stood on before (`previous` in `.capabilities/fork_put-back.json`) and the one it carries now (`.capabilities/upstream-sync.md`),
which the fork's working files hold again,
fails unless that record's `allow` list names the file and the line with the reason the fork needs it.
An entry with no reason fails, and so does an entry whose line is no longer put back.
A line counts as taken out when the file holds it fewer times after than before and upstream's file no longer holds it anywhere;
lines are compared trimmed, and a line under 20 characters, a lockfile, a generated file and a snapshot are not compared.
`--list` prints every put-back line as an allow entry.
A clone that lacks either upstream commit fetches both into a throwaway repository, never its own, and then checks its HEAD.
When they cannot be fetched either, the check prints that it was SKIPPED and passes; with `--strict`, or with `CI` set, it fails.
