# Talon's command client drives Cursorless in the window

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `8acaf0b1a` `e5511fc5d` `d122c9377` `46ae37fb6` `912caaec7` `cff2f2da3` `6fcd9e279` `e20bd9fa1` `689b1ad58` `e211990eb` `433f69f87` `84cb09c20` `acbb6ea5e` `8c35cb27e` `05ac3e164` `1b1901cc7` `2be77a4cb` `278673803` `f4f1269ef` `a86cfb701` `730a7a19c` `dbe6d686e` `c21b72150` `d549fea97` `3f48146aa` `26f7cd25c` `7a45cf990` `a3b5a3c74` `e1ab3e2cd` `1618f4b2b` `a403cf9ea` `d0b81b35b` `6a374a236` `2936ec0dd` `7192fcc26`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/main/commandServer/` `src/renderer/src/commandServer/` `src/renderer/src/cursorless/` `src/renderer/src/hats/windowEditor.ts` `src/renderer/src/hats/windowIde.ts` `src/renderer/src/hats/windowFlash.ts` `src/renderer/src/hats/doorPress.ts` `src/renderer/src/hats/windowScopes.ts` `docs/talon-door.md` `talon/infinitary_app.py` `src/renderer/src/commandServer/webTreeSitter.ts` `src/renderer/src/commandServer/windowTreeSitter.ts` `src/renderer/src/cursorless/queries/` `src/shared/codeLanguages.ts` `talon/infinitary_cursorless.py` `tests/browser/cursorless-door.test.ts` `tests/browser/cursorless-scout-find.test.tsx` `tests/e2e/talon-door.spec.ts` `tests/browser/cursorless-door-pairs.test.ts` `tests/e2e/cursorless-pair-scopes.spec.ts` `src/renderer/src/hats/windowTake.ts` `tests/browser/cursorless-door-copy.test.ts` `src/renderer/src/hats/focusedElementType.ts` `tests/browser/fork_cursorless-door-card-copy.test.ts` `tests/browser/fork_cursorless-two-column-copy.test.tsx`

## What

With Cursorless on, Talon's command client can send Cursorless commands to Infinitary the way it sends them to VS Code: a request file in the command server's folder and Command-Shift-F17. The window runs `cursorless.command` through Cursorless's own engine, bundled at the commit the hats part pinned, on the hats a person sees; `cursorless.toggleDecorations` shows or hides the hats. Each text box is its own editor. A cursor command in a box other than a message box answers with the fallback Talon types (never in a password box, and not at all with the Settings switch "Type at the cursor in input boxes", on by default, turned off), and a cursor named another way is refused in words. Scout runs the window's Find in this card, so wherever Find is refused, such as with no card shown, scout is refused in Find's words. Paste, snippets, flash and highlight work, and a spoken hat presses the button it sits on. Cursorless's "link" on the page is the link or button a word sits in, and its "block" the paragraph or bullet, given through a hook in the vendored engine for the host's own scope handlers, so "follow link" works on named links, buttons and addresses with no dot; "take file" selects every line of the page. A block of code in a card, in one of thirteen languages, is a file of its own, parsed by web-tree-sitter with Cursorless's queries and the grammars bundled in the app, so "take funk" and "take key" work on it. Pairs such as "round" and the comma-separated item work on the page's words, a card's words, code and a message box; in a card a pair over several lines is one selection on the card cursor, and with that switch off is taken only in a block of code that names its language and refused in words elsewhere. Each card's or panel's page is an editor of its own and each `pre` of the window that names no language a plain-text file of its own, so copying a range or pair over several of their lines reads and flashes only their words, never the window's drawn beside them, and a range from the window's words into a card's is refused in the engine's words. A card's or panel's page keeps the page's own order in its editor, which a take follows, so a range or pair down one column of a maximized card in two columns leaves out the other column's lines (`editorsOf` in `hatAllocator.ts`). A command that opens a box, such as Annotate, keeps the cursor in that box instead of Cursorless putting the old selection back. The repository's `talon/` files declare the Infinitary app once for Talon and turn on Cursorless and the command client in its window, naming the folder.

The card-authoring text in `src/core/prompts/cardContract.ts` (an upstream file; a later merge keeps the sentence) asks agents to write each code block as `<pre><code class="language-ts">`, so code scopes answer on a card's code. `jsonl.scm` is gone: no language uses it.

## Why

A person who works by voice names any word or button on the screen with Cursorless's own speech, not only with keys.

## Where it lives

src/main/commandServer (the files and the key), src/main/windowRuns.ts and src/shared/windowRun.ts (the `command-server` ask), src/renderer/src/commandServer (the engine and the requests it answers), src/renderer/src/cursorless (the vendored engine), src/renderer/src/hats/windowEditor.ts, windowIde.ts, focusedElementType.ts and windowScopes.ts, src/shared/hatsActions.ts (`hats-type-at-cursor`), src/core/storage/settingsStore.ts (`type-at-cursor`), talon/ (Talon's side), docs/talon-door.md.

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no Cursorless support of any kind.

## For the merge

Keep. Upstream v0.8.18's window ask schema has no `command-server` kind; add it to `windowRunAskSchema` with the result's `value` and `warnings`. The new packages in package.json (lodash-es, itertools, vscode-uri, immer, immutability-helper, uuid, tinycolor2, nearley, moo, web-tree-sitter, @cursorless/tree-sitter-wasms and @cursorless/talon-tools) come with the vendored engine.

A copy, bring or get text over several lines of the window's own text copies, writes or answers the words a take of the range selects, a block of code between its ends included and another column's lines left out: the vendored `CopyToClipboard.ts`, `BringMoveSwap.ts` and `GetText.ts` read them through `takenText` in `lib-engine/util/targetUtils.ts`, which asks the target's editor for `takenText`, an optional member the fork adds to `TextEditor` in `lib-common/types/TextEditor.ts`, in place of `contentText` (`src/renderer/src/cursorless/README.md`). Keep all five at an engine update, and keep `WindowDocument.getText` unfiltered, since the engine's searches count offsets through it.

The app leaves the command server folder in its temp folder when it quits, so any journey that starts the app with an environment of its own gives it its own TMPDIR, as tests/e2e/user-data-folder.spec.ts does; otherwise the run ends with "left 1 temp entry behind".

Crown, center and bottom put the named word itself at the top, middle or bottom of each list holding it, in a card's page and in the window, through the vendored engine's `Scroll.ts`, which calls the window editor's `revealRangeAt` (named in `src/renderer/src/cursorless/README.md`).
