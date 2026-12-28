# Cursorless engine

The files here are Cursorless's own engine, copied from
https://github.com/cursorless-dev/cursorless at commit
`3c77c47807541aaac08a2f2875a403992d0d4d9c` (MIT license, `LICENSE` in this
folder). The window places hats and runs spoken commands with this code, so
both match what a person sees in VS Code. `lib-engine` is a private workspace
package of Cursorless's repository and is not on npm, so it is copied.

- `lib-engine/` comes from `packages/lib-engine/src`.
- `lib-common/` comes from `packages/lib-common/src`.
- `lib-sentence-parser/` comes from `packages/lib-sentence-parser/src`.
- `lib-common/cheatsheet/` comes from `packages/lib-common/src/cheatsheet`: `getCheatsheetInfo`, which the Cursorless panel's page is built from (`docs/hats.md`, "The cheatsheet").

Left out, since nothing here reads them: every test and test helper, scripts,
the cheat sheet's page (`lib-cheatsheet`, which the panel redraws), tutorials, scope visualizer decorations and the Vite helper.

Changes from upstream, each only to run here:

- `@cursorless/*` imports point at these folders.
- `allocateHats` takes an optional `allowStyle(token, style)`, which lets the host keep a word to the styles of its pane (docs/hats.md, "Pane shapes").
- A file with `// @ts-nocheck` on its first line failed this project's
  `noUncheckedIndexedAccess`, which upstream does not enable.
- `lib-engine/core/HatTokenMapImpl.ts` has `setTokenHats`, which takes the
  hats the window drew in place of the engine's own allocation
  (`src/renderer/src/hats/hatAllocator.ts`).
- `lib-engine/cursorlessEngine.ts`, `lib-engine/runCommand.ts` and
  `ScopeHandlerFactoryImpl.ts` take `scopeHandlers`, the host's own scope
  handlers, asked before the engine's: the window's "link" and "block" come
  from the page's elements (`src/renderer/src/hats/windowScopes.ts`).
- `lib-engine/util/allocateHats/getRankedTokens.ts` takes `shared`, a list of editors whose tokens rank as one list under the host's own comparison, and `allocateHats.ts` passes it as `sharedRanking`: the window's page and its blocks of code rank by distance down one column of text (`src/renderer/src/hats/hatAllocator.ts`).
- `lib-common/types/TextEditor.ts` has `takenText`, the words a take of a range selects, which can differ from the document's lines between its ends; `takenText` in `lib-engine/util/targetUtils.ts` reads them in place of a target's own text when its editor gives them, and `lib-engine/actions/CopyToClipboard.ts` copies and `lib-engine/actions/BringMoveSwap.ts` brings what it reads, so a range over several of the window's lines copies and brings the words its take selects (`src/renderer/src/hats/windowEditor.ts`).
- `queries/` comes from `resources/queries` for the languages the window bundles (`src/shared/codeLanguages.ts`) and the files they import; the grammars are `@cursorless/tree-sitter-wasms`, read by `../commandServer/windowTreeSitter.ts`.
- `lib-common/cheatsheet/getCheatsheetInfo.ts` has `getDefaultCheatsheetInfo`, and `getDefaultSpokenFormEntries` (the default map's entries, which `getDefaultSpokenFormEntriesOf` builds), so a person's Talon file can be laid over them
  (`../hats/cheatsheetBuild.ts`).
- `lib-engine/actions/Scroll.ts` calls an editor's `revealRangeAt` when it
  has one, with the targets' own characters, in place of `revealLine`: one
  line of the window's text can be a whole paragraph, so crown, center and
  bottom place the word itself (`src/renderer/src/hats/windowEditor.ts`).
- `lib-common/index.ts` and `lib-engine/index.ts` drop the exports of the
  files left out, and `lib-common/index.ts` exports `FakeCapabilities`.
- `lib-common/ide/fake/FakeCapabilities.ts` types `commands` as `CommandCapabilityMap`, so the window's IDE can answer an action (`WindowCapabilities` in `src/renderer/src/hats/windowIde.ts`).

The IDE the engine runs in is `../hats/windowIde.ts`, and the editor is
`../hats/windowEditor.ts` (`docs/talon-door.md`). Update the pinned commit
and the copied files together.
