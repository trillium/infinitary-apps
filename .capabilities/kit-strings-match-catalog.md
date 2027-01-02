# The Kit's English strings are tested against the catalog

- Status: kept (compared with upstream release v0.8.25 and upstream main 876de5239)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: temporary
- Remove when: upstream's message compiler tests compare the generated Kit strings with the catalog
- Forwarded: no
- Present in the tree: `tests/generate-messages.test.ts` `release-notes/changes/kit-strings-match-catalog-test.json`

## What

A test compiles the real catalogs and asserts that the Kit's English `Localizable.strings` carries the catalog's wording of `accountsAntigravityEnded`. No app behavior changes.

## Why

A generated Kit file on one computer said the Antigravity line had finished while the catalog said ended. The file is an untracked build output, so only a test can keep the compiler's output and the catalog in step.

## Where it lives

tests/generate-messages.test.ts, release-notes/changes/kit-strings-match-catalog-test.json

## Checked against upstream

Upstream main 876de5239 has no test that compares the generated Kit strings with the catalog.

## For the merge

Keep the test while it passes; when upstream tests the generated strings itself, drop this entry.
