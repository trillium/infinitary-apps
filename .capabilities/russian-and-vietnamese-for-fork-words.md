# Russian and Vietnamese for the fork's own words

- Status: kept (compared with upstream main a5f3b9c006 and release v0.8.19 ac237236f)
- Commits: `5e7673f39` `260a6cdfe` `e65f2897b` `b448c96da` `84f0eb55a`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

The fork's own messages are written in Russian, its docs-site sections are brought into Russian and Vietnamese, and the phone's card and settings bundles are regenerated for them; one test keeps the app's plural forms when the running Node names others. Fork phrases are now English only ([english-only-fork-words.md](english-only-fork-words.md)): these translations stay as written, and a later fork phrase needs none.

## Why

Upstream ships Russian and Vietnamese catalogs, but the fork's features add words upstream does not have.

## Where it lives

src/shared/i18n (72 generated files conflict), docs-site, phone bundles

## Checked against upstream

Upstream already had Russian and Vietnamese before the sync point and keeps adding them (for example bc1676f24); it has no words for the fork's features, so each fork feature keeps its own words. Upstream's Polish (799bd02c5, in main after v0.8.19) has none of the fork's phrases, which read in English there. Regenerate the catalogs at the merge.

## For the merge

Keep the words for kept features; delete the words of any feature that is later dropped. A language that lacks a fork phrase, such as upstream's Polish, needs none written, since the phrase is on the English-only list.
