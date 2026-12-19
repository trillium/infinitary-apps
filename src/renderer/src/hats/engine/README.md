# Cursorless hat allocator

The files here are Cursorless's own hat allocator, copied from
https://github.com/cursorless-dev/cursorless at commit
`3c77c47807541aaac08a2f2875a403992d0d4d9c` (MIT license, `LICENSE` in this
folder). Hats in Infinitary are placed by this code, so they match what a
person sees in VS Code. `lib-engine` is a private workspace package of
Cursorless's repository and is not on npm, so this folder holds the part of it
that allocates hats and the little of `lib-common` that part reads.

- `engine/` comes from `packages/lib-engine/src`: `util/allocateHats/*`,
  `tokenGraphemeSplitter`, `tokenizer`, `WordTokenizer` and `asciiRange`.
- `common/` comes from `packages/lib-common/src`: `types/Position.ts`,
  `types/Range.ts`, `util/*` and the hat stability and style types.
- `common/types.ts` and `common/index.ts` are Infinitary's own: the IDE adapter
  (the window's text as one editor, built by `../hatAllocator.ts`) is typed
  there as the few members the allocator reads.
- `lodash.ts` writes out the six lodash-es functions the allocator uses, so the
  window takes no new package.

Changes from upstream, each only to run here: imports point at these folders,
`TokenGraphemeSplitter` has no spoken-forms (Talon) input, and a few indexed
reads carry a non-null mark for this project's stricter compiler settings.
Update the pinned commit and the copied files together.
