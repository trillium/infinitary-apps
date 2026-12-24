# Talon's command client drives Cursorless in the window

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `8acaf0b1a` `e5511fc5d` `d122c9377` `46ae37fb6` `912caaec7` `cff2f2da3` `6fcd9e279` `e20bd9fa1`
- Upstream change: none
- Present in the tree: `src/main/commandServer/` `src/renderer/src/commandServer/` `src/renderer/src/cursorless/` `src/renderer/src/hats/windowEditor.ts` `src/renderer/src/hats/windowIde.ts` `src/renderer/src/hats/windowFlash.ts` `src/renderer/src/hats/doorPress.ts` `src/renderer/src/hats/windowScopes.ts` `docs/talon-door.md` `talon/infinitary_app.py` `src/renderer/src/commandServer/webTreeSitter.ts` `src/renderer/src/commandServer/windowTreeSitter.ts` `src/renderer/src/cursorless/queries/` `src/shared/codeLanguages.ts` `talon/infinitary_cursorless.py` `tests/browser/cursorless-door.test.ts` `tests/browser/cursorless-scout-find.test.tsx` `tests/e2e/talon-door.spec.ts` `tests/browser/cursorless-door-pairs.test.ts` `tests/e2e/cursorless-pair-scopes.spec.ts`

## What

With Cursorless on, Talon's command client can send Cursorless commands to Infinitary the way it sends them to VS Code: a request file in the command server's folder and Command-Shift-F17. The window runs `cursorless.command` through Cursorless's own engine, bundled at the commit the hats part pinned, on the hats a person sees; `cursorless.toggleDecorations` shows or hides the hats. Each text box is its own editor. A cursor command in a box other than a message box answers with the fallback Talon types, and a cursor named another way is refused in words. Scout runs the window's Find in this card, so wherever Find is refused, such as with no card shown, scout is refused in Find's words. Paste, snippets, flash and highlight work, and a spoken hat presses the button it sits on. Cursorless's "link" on the page is the link or button a word sits in, and its "block" the paragraph or bullet, given through a hook in the vendored engine for the host's own scope handlers, so "follow link" works on named links, buttons and addresses with no dot; "take file" selects every line of the page. A block of code in a card, in one of thirteen languages, is a file of its own, parsed by web-tree-sitter with Cursorless's queries and the grammars bundled in the app, so "take funk" and "take key" work on it. Pairs such as "round" and the comma-separated item work on the page's words, a card's words, code and a message box; in a card a pair over several lines is one selection on the card cursor, and with that switch off is taken only in a block of code that names its language and refused in words elsewhere. A command that opens a box, such as Annotate, keeps the cursor in that box instead of Cursorless putting the old selection back. The repository's `talon/` files declare the Infinitary app once for Talon and turn on Cursorless and the command client in its window, naming the folder.

The card-authoring text in `src/core/prompts/cardContract.ts` (an upstream file; a later merge keeps the sentence) asks agents to write each code block as `<pre><code class="language-ts">`, so code scopes answer on a card's code. `jsonl.scm` is gone: no language uses it.

## Why

A person who works by voice names any word or button on the screen with Cursorless's own speech, not only with keys.

## Where it lives

src/main/commandServer (the files, the key and the folder's removal at quit), the two hooks in src/main/mainWindow.ts (each main window follows the key; the app takes the folder away on `will-quit`), src/main/windowRuns.ts and src/shared/windowRun.ts (the `command-server` ask), src/renderer/src/commandServer (the engine and the requests it answers), src/renderer/src/cursorless (the vendored engine), src/renderer/src/hats/windowEditor.ts, windowIde.ts and windowScopes.ts, talon/ (Talon's side), docs/talon-door.md.

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no Cursorless support of any kind.

## For the merge

Keep. Upstream v0.8.18's window ask schema has no `command-server` kind; add it to `windowRunAskSchema` with the result's `value` and `warnings`. The new packages in package.json (lodash-es, itertools, vscode-uri, immer, immutability-helper, uuid, tinycolor2, nearley, moo, web-tree-sitter, @cursorless/tree-sitter-wasms and @cursorless/talon-tools) come with the vendored engine.

Keep the `will-quit` hook in src/main/mainWindow.ts: the app takes away the command server folder its windows served as it quits, so a journey's run root keeps nothing of a quit app. A journey that starts the app with an environment of its own still gives it its own TMPDIR, as tests/e2e/user-data-folder.spec.ts does, so a close that has to kill the app leaves nothing in the run root either; otherwise the run ends with "left 1 temp entry behind".
