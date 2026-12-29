# The fork's own words are English only

- Status: kept (compared with upstream main c61f81d4b)
- Commits: `b29433266` `36ac3b02b`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/english-only.ts` `scripts/refresh-english-only.ts` `.capabilities/english-only/messages.txt` `.capabilities/english-only/docs-site.txt`

## What

A message, docs site page or docs site section that only the fork has needs English alone. `.capabilities/english-only/messages.txt` names the message ids, and `.capabilities/english-only/docs-site.txt` the pages and the sections as `page.md#heading-id`. `node scripts/generate-messages.ts --check` lets a translation lack a listed message, and refuses a listed id English lacks; `node scripts/docs-site-languages.ts --check` lets a shipped language lack a listed page, or its translated page a listed section, and `--stamp` records that page's English less the section. A listed message or section a language already has is held as before, and everything else keeps upstream's rule. The app words a missing message in English wherever the catalog is compiled: the window's shared and per-language modules, the panels, the phone card and settings bundles, and the iOS and Android string files. `node scripts/refresh-english-only.ts <upstream commit>` rewrites both lists with what the fork's English has and upstream's lacks, and the merge helper runs it before its generators.

## Why

The captain cares only about English for the fork's own features. Upstream added Polish (799bd02c5) with words for upstream's messages alone, so the upstream merge's message check refused every fork-only message.

## Where it lives

scripts/english-only.ts and scripts/refresh-english-only.ts (fork only), .capabilities/english-only/, scripts/generate-messages.ts (`checkTranslation`, `compileCatalogs`'s `englishOnly`, `main`), scripts/docs-site-languages.ts (`headingsOf`, `withoutSections`, `listedSections`, `englishFor`, `languageProblems`, `readSiteLanguages`, `stamp`), scripts/desktop-build.ts (`BUILD_SCRIPTS_THAT_SHIP_NOTHING`), .capabilities/merge/merge-helper.mjs (`runGenerators`) and its README, upstream-sync.md, AGENTS.md ("Every change" item 2), CONTRIBUTING.md ("Translations"), docs/i18n.md ("Translating", "The checks"), docs/docs-site.md ("Translated pages", "The languages check"), docs/release-notes.md, the design skill's copy/glossary/README.md, and the tests tests/english-only.test.ts, tests/generate-messages.test.ts, tests/docs-site-languages.test.ts, tests/catalog-merges.test.ts (the throwaway project's files) and .capabilities/merge/test/helper.test.mjs

## Checked against upstream

Upstream main c61f81d4b holds every catalog language to every message and every shipped language to every docs page, with no list and no refresh; its `checkTranslation`, `compileCatalogs`, `languageProblems` and `stamp` read as the fork found them.

## For the merge

Keep. Carry the edits to `checkTranslation`, `compileCatalogs`, `main`, `languageProblems`, `readSiteLanguages` and `stamp` onto upstream's versions. Keep the list passed in the three tests of tests/generate-messages.test.ts that compile the project's own catalogs, and keep `scripts/english-only.ts` named in desktop-build.ts's `BUILD_SCRIPTS_THAT_SHIP_NOTHING` and in tests/catalog-merges.test.ts's throwaway project. The merge helper rewrites both lists against upstream before its generators; a merge made without it runs `node scripts/refresh-english-only.ts <upstream commit>` before `pnpm generate:messages`.
