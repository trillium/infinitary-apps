# Russian and Vietnamese for the fork's own words

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `5e7673f39` `260a6cdfe` `e65f2897b` `b448c96da`
- Upstream change: none

## What

The fork's own messages are written in Russian, its docs-site sections are brought into Russian and Vietnamese, and the phone's card and settings bundles are regenerated for them; one test keeps the app's plural forms when the running Node names others.

## Why

Upstream ships Russian and Vietnamese catalogs, but the fork's features add words upstream does not have.

## Where it lives

src/shared/i18n (72 generated files conflict), docs-site, phone bundles

## Checked against upstream

Upstream already had Russian and Vietnamese before the sync point and keeps adding them (for example bc1676f24); it has no words for the fork's features, so each fork feature keeps its own words. Regenerate the catalogs at the merge.

## For the merge

Keep the words for kept features; delete the words of any feature that is later dropped.
