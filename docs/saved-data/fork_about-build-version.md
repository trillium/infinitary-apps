# This build's version in About

Whether About Infinitary shows the full version of the build that runs (`docs/alpha.md`,
"Fork versions") is one row of the settings table,
`about-build-version`,
absent until someone turns it off or on (`src/core/storage/fork_aboutBuildVersion.ts`).
A build before it never reads the row,
so it is no migration and the format revision stays as it is.
