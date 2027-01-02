# The switch for a web view page's press

The switch "Ask your approving devices from a web view page" is one row of the settings table, `unattended-page-press`, absent until someone turns it off or on (`src/core/storage/fork_pageApprovals.ts`).
A home that never saved it reads it on.
A build before it never reads the row.
It is no migration, and the format revision stays as it is.
