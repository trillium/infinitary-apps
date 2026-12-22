# Cursorless hats

Settings → Keyboard has a Cursorless group.
Its switch is on by default in every home and a person turns it off in Settings: while it is off no word is measured, no hat is drawn, no key answers and the keyboard is not recorded, so the window behaves as it did before.
Turned on, a hat sits over one letter of each word the window shows, except in Settings, where only what a person can press or pick wears one, and a person names a word by its hat, as in Cursorless for VS Code.
The group copies VS Code's Cursorless settings (cursorless-dev/cursorless at 3c77c47, `packages/app-vscode/package.json`).

## The setting

`src/shared/hats.ts` owns the model and the saved row (`hatsSettingsSchema`).
The row is `settings.hats`, read and written through `inf:settings:hats:get` and `inf:settings:hats:set`, and pushed whole on `inf:settings:hats` after every write, so every window agrees.
A window that views another Mac's first mate reads and saves the same row, asked of a first mate that lists `hats-settings` (`docs/view.md`).
The first mate reaches it through the `hats` line of the action catalog (`src/shared/actions.ts`), with the value `{ enabled?, showOnStart? }`; a panel cannot read it yet (`PANEL_SETTINGS.hats`).
A row an older or newer build wrote that this build cannot read is the defaults, which have the switch on.

| Row | VS Code's setting | Default |
| --- | --- | --- |
| Cursorless switch | none: Infinitary's own | on |
| Show hats at start | `cursorless.showOnStart` | on |
| Hat colors | `cursorless.hatEnablement.colors` | blue, green, red, pink, yellow |
| Hat shapes | `cursorless.hatEnablement.shapes` | none beyond the plain shape |
| Hat size | `cursorless.hatSizeAdjustment` | 0 percent |
| Hat height | `cursorless.hatVerticalOffset` | 0 percent |

VS Code's other Cursorless settings stay at their defaults: penalties, stability, redraw delay, word separators, theme colors and keyboard mode.

## Show or hide hats

`hats.toggle` is VS Code's `cursorless.toggleDecorations`.
It hides the hats and leaves Cursorless on, so hat mode refuses while they are hidden and the Settings switch stays on.
Turning the switch on shows the hats when Show hats at start is on.
It has a key on a Mac (⌃⌥H) and none on Linux and Windows, where command search runs it; it refuses in words while the switch is off.
`window run` runs it, since it only changes how the window looks.

## What wears a hat

`src/renderer/src/hats/hatTargets.ts` reads the window's own document as lines of text, and a line is the unit Annotate lights: a paragraph, a bullet or a table row, across bold words and links, never one text node.
The nearest ancestor that is not inline groups the text, a table row joins its cells with a space, a preformatted run and a text box's value are cut at each newline, and a button, a flex item or an inline-block stands alone.
A text box's value is laid out by a hidden mirror as the box does.
A line that is partly scrolled out of view keeps only its visible span.
Text clipped by an ancestor that hides or scrolls its overflow, such as a row cut by an ellipsis or a pane scrolled past its edge, keeps only the part that shows, and a message box's words under another layer, such as command search, wear no hat.
Another part of a word's own control laid over it does not hide it: a theme tile's unseen radio covers the tile, and its name still wears a hat.
Text in a card's or panel's frame wears hats through the bridge ("Cards and panels").
A text node whose paragraph, bullet or row is out of view is skipped before any line of it is measured.
A scan keeps at most `HAT_SCAN_LIMIT` lines that show in the window and runs again, a moment after the page changes, scrolls or resizes.
A change the overlay itself makes (its hats, its mirror) never starts a scan.

## Where hats are left out

Settings is for picking, not reading, so a hat there sits only over what a person can press or pick: a tab, a button, a link, a summary that opens a section, and a label that names a control, such as a theme tile, a hat color's box or a card size.
A row's title, its description and a section's label wear none, and a text box keeps its hats.
Each of those hats is one `follow` presses, so following a theme tile's hat picks that theme.
A region marked `data-hats-only-controls` keeps hats to its controls this way (`wearsHats` in `hatTargets.ts`); both Settings screens, the desktop's and a phone width's list, carry the mark, and so does the top bar while Settings shows, so its title wears none, and the controls are the ones `follow` presses (`CONTROLS` in `doorPress.ts`).
Everywhere else every word wears a hat, a card's above all, since a card is read and annotated word by word, and so does a card's own page.
Talon reads the same lines, so a Cursorless command finds no static Settings words either.

A browser's web-view page draws no hats and refuses `hats.toggle` and `hats.take` in words: the web view answers the key recording with a bare answer and never sends the keys back, so no hat could be named and Escape could not leave hat mode (`docs/web-view.md`).
The Cursorless group still shows in that page's Settings, since the row is saved for the whole home.
The Cursorless engine loads only once the switch is on: the overlay is a lazy chunk the window fetches when the saved row reads on.

## Allocation

The allocator is Cursorless's own, vendored with the rest of its engine from cursorless-dev/cursorless at 3c77c47 (MIT) in `src/renderer/src/cursorless/` (`README.md` there names what was kept and changed).
Talon can run Cursorless commands on those hats (`docs/talon-door.md`).
A spoken command whose target or destination is the cursor, while the cursor is in a text box the engine does not edit, a card or panel frame, or the task browser's page, is answered with Cursorless's fallback, which Talon types in that box (`docs/talon-door.md`, "The fallback").
Scout opens the card's find with the named words.
`src/renderer/src/hats/hatAllocator.ts` is the Infinitary IDE adapter: it joins the page's read-only lines into one text editor and makes each text box an editor over its whole value (`windowEditor.ts`), puts the reference cursor on the line nearest the focused control or the middle of the window, and runs `allocateHats` with Cursorless's balanced stability, so a hat stays on its word while the page changes: each page line's offsets belong to the run of its paragraph, bullet or row it came from (`slotFor`; a button or chip inside a paragraph splits it into runs that each keep their own identity), not to its place among the lines in view, so scrolling keeps every hat, and when the text of a node changes the slots of the lines after the edit follow their lines (`carried`); a text box's offsets are its own text's, so scrolling keeps every hat there too, and an edit moves the box's old hats by the edit before the next allocation (`movedByEdit`), so the hats after it stay on their words.
A message box that holds text and shows none of it, because a card covers it or it is scrolled away, is still an editor a command can write in, and wears no hats.
A Talon command that selects a line made of several pieces, such as a link inside a paragraph, selects from the first piece to the last (`windowEditor.ts`); a line of a card's own page is read by its bridge, and a Talon command on such words goes through that page (`docs/talon-door.md`); the reference cursor stays on a line of the window's own text.
A hat is a style over one character of a word: grey with no colour, or a colour and a shape when they are on, costing one point each.
The engine ranks words by their distance from the cursor and gives each the cheapest style that is free over one of its characters, by penalty first; among equal penalties it avoids a word's first letter.
A character no key names is left without a hat.
The allocation is frozen while hat mode is on, so a hat does not move under the keys: hat mode first reads the page as it is now, holds the keys it records until that read lands, then runs them in order against the frozen hats.

## Hat mode

`hats.take` starts it, from ⌃⌘H on a Mac or from command search anywhere.
It records the window's keys (`window.infinitary.keyboard.record`), so no key reaches the control under it and focus does not move, and it stops recording when the mode ends.

1. Type the character a grey hat sits over.
   On a layout without Latin letters a letter is the physical key's, as for every key (`docs/keyboard.md`), and a symbol typed with Option or AltGr names the hat over that symbol (`hatKeyOf`).
   For a coloured hat, first hold ⇧ with the colour's letter (`HAT_COLOR_KEYS`), then for a shaped hat ⇧ with the shape's letter (`HAT_SHAPE_KEYS`), then the character.
   The two letter sets never share a letter, and the legend under the status line names each colour and shape that is on.
2. Hold ⌃ with an action's letter first to change what the hat does (`HAT_ACTION_KEYS`): the default takes the word, ⌃C copies it, ⌃B brings it into the message box that had focus, ⌃P points at it, ⌃O follows it by clicking its link or button, ⌃X chucks it and ⌃G changes it.
3. Backspace takes back a key and Escape leaves.

Chuck, change and bring write, so they work only in a message box or text box that can be edited: a field marked `data-composer-field`, which includes the Annotate note box, or a text box inside a card.
They refuse in words in any other field, in a secret field (a password, one-time code or card-number box), in a read-only or disabled box, in read-only text, or when the word is no longer where its hat was drawn (`runHatAction`).
The writes go through the message box's own edit (`editMessageBox`), so undo and the field's draft see them as typing.
Copy uses the clipboard helper and says so in the status line when the write is refused.
A hat with no match, or an action that cannot run, says so in the status line and keeps nothing selected.
Take and point both select the word, so they read alike.

## Cards and panels

A card's or panel's frame is another page, so its bridge (`src/shared/plugins/frameHatsScript.ts`, spliced into `FRAME_BRIDGE_SCRIPT`) reads its words for the window, as it does for finding.
The window sends `hats-read` with the part of the frame the person sees, and the bridge answers `hats-lines` with its lines (the same grouping as the window's) and the values of its text boxes, at most `FRAME_HATS_LINES_MAX` lines of `FRAME_HATS_LINE_MAX` characters.
The window allocates hats over the frame's lines and the window's own as one view, asks `hats-place` for where each hat's character sits, and draws the hat over the frame.
The window draws every hat, never the page, so one allocation, one set of colors and one legend serve the window and its frames; it draws only the points the page answers that fall inside the part of the frame that shows.
Each read arms one `hats-moved` in the page: the first scroll, change, typed character, loaded picture or ended animation after it says so, a moment later and with no time limit, and the window's next read arms it again, so the window reads again and its hats follow; a page born after a read (a card body rebuilt, a panel that finishes loading) says so when it is ready, and the hats of a card that closes go with it.
A line is in view as a whole when its paragraph, bullet or row shows, so a link or bold word scrolled out of view keeps its characters in the line and the hats after it stay put; words in a closed `<details>` other than its summary wear no hat.
A hat action goes back as `hats-act` after the window gives the frame its focus, since a page may click or edit only while its frame holds focus: `take` selects the word in the frame, `follow` clicks its link or button, `edit` chucks, changes or inserts in a text box of the card, leaving the caret there, `caret` puts a text box's caret between two characters, and `scroll` scrolls the page to the word and takes no focus.
A `hats-place` entry that names an end also answers the rectangles of those characters, which Talon's flash and highlight draw over until the page reads again.
Bring from a text box of a card sends `insert`, which writes the word into the box the page holds focus in, never a secret one.
A word is acted on only while the page still reads it as it did at the read, so a card that rewrites its text in between gets `moved`.
The window shows its own hats first and the pages' when they answer, keeping the pages' last hats drawn and allocated meanwhile, so a card's hat neither blinks nor changes letter and a page that never answers costs only its own hats.
Escape leaves hat mode at once, even while a page has not answered.
The bridge answers `hats-acted` with `done`, `moved` (the page changed since the read), `none` (nothing to follow) or `locked` (read-only text, a read-only or disabled box, or a word outside a text box), and the window says so in words.
Every message carries the document id and a sequence number, and the window takes an answer only for the sequence it asked.
The page keeps each read for 30 seconds after a newer read replaced it, the span the window keeps a phrase's placement beside newer ones, so a spoken phrase that names hats drawn when it began still acts on that read's words while each still reads as it did, and refuses once it changed.
A secret field is never read, placed or edited, and a card's page cannot learn more than it already shows.
`docs/live-prototype-security.md`, "Hats in a card" holds the permissions.

## Code scopes

A block of code is a file in its language, so Cursorless's language scopes ("function", "class", "key" and the others whose queries read one syntax tree) work on it as in VS Code; "pair" and the comma-separated item scopes misplace on window text (FORK-959).
The file holds only the lines in view, as everything in view is what wears a hat, so a function partly scrolled out is taken and copied in part.
The window and a card's bridge name a block by its `pre`: the language comes from a `language-ts` or `lang-py` class or a `data-language` on the `pre` or its `code`, read by `codeLanguageOf` (`src/shared/codeLanguages.ts`, which also lists the 13 language ids and the grammar each uses: TypeScript, TSX, JavaScript, JSX, Python, JSON, JSON with comments, CSS, HTML, shell, YAML, Go and Rust).
A block that names no such language stays plain text in the page's editor, where only the scopes that read text alone work.
`editorsOf` (`hatAllocator.ts`) makes each named block an editor of its own (`windowEditor.ts`, `code:<n>`, stable while the page changes), so its lines are the file the grammar parses, and its words rank by distance down the window's text beside the page's, through `sharedRanking`.
A crewmate's Edit diff is a block too, when its path names a language: its added and unchanged rows are the file, and its removed rows stay plain text outside it.
A card page's blocks arrive as the `code` pair (block id, language) on each `hats-lines` line (`frameHatsScript.ts`); a line's blank neighbours are not read, so the parsed file has no blank lines.
While a block is in view, `loadCodeLanguages` (`commandServer/engineHost.ts`) reads the grammar and Cursorless's own queries for each language in view and for each language a hat the command names sits in (a card's code that the window's own scan does not read), and only then does the engine ask for a scope.
The grammars are `@cursorless/tree-sitter-wasms`' files and the parser is web-tree-sitter's, both bundled by the build (`commandServer/windowTreeSitter.ts`) and read from the app, never fetched from outside; the window's policy already allows WebAssembly (`wasm-unsafe-eval`, `docs/architecture.md`, section 4), so the policy is unchanged.
The queries are Cursorless's, copied for those ids at the pinned commit into `src/renderer/src/cursorless/queries/` (`README.md` there), and each loads when its language is first met.
The grammars, parser wasm and queries are built into the renderer's assets and are the app's only addition; the package that holds the grammars is a build-time input, so the packaged app carries no second copy.
A take that runs over several lines of a card's block selects them as one, inside that block only: `hats-act` carries the later line (`lineEnd`, `endTo`, `endWord`), and the page refuses it, in words, when either end moved or the later line is in another block or in prose.
Code is read-only, so scopes select, copy and flash there and the edits stay refused in words.

## Hat colors

The hats' colours are the `--hat-*` tokens of `src/renderer/src/design/tokens/colors.css`, one for grey and one for each of VS Code's nine colours, in the dark and the light theme.

## Tests

`src/shared/hats.test.ts` holds the model and the key resolution.
`src/renderer/src/hats/hatAllocator.test.ts` runs the adapter's own editor over the engine with stand-in lines: the grey hat, first-letter avoidance, plain before shaped, a hat staying on its word as the view scrolls, and which letters stay bare.
`src/renderer/src/commandServer/webTreeSitter.test.ts` runs Cursorless's own queries over each bundled grammar and finds a scope in a sample of each language.
`tests/browser/cursorless-door-code.test.ts` runs "take funk" and "take key" on code in a real layout, and `tests/e2e/cursorless-code-scopes.spec.ts` runs it in a card of the packaged window under its own policy.
`src/renderer/src/hats/hatsState.test.ts` holds the switch, the toggle and the key recording.
`src/renderer/src/hats/hatActions.test.ts` holds which fields chuck, change and bring may write, and copy's write and its notice.
`tests/browser/hats-settings.test.tsx` draws the real window: a card's title wears a hat on every word, and Settings, Appearance puts hats on its tabs and theme tiles and none on a row's title or description.
`tests/browser/hats-scan.test.ts` scans a real layout: a bullet with bold words and a link, a table row, a button and a preformatted block as lines, clipped and scrolled text, a covered message box and the measuring a busy window needs, counted, never timed.
`tests/browser/frame-hats.test.ts` runs the real bridge in a sandboxed frame: line grouping, secret fields, take, follow, chuck and its refusals, and placement.
`tests/browser/hats-overlay-pages.test.tsx` runs the overlay over a stand-in page: a page that never answers costs only its own hats, a card's hat keeps its letter across a rescan, a closed card's hats go, hat mode holds its keys until the fresh read lands, and Escape leaves at once.
`tests/browser/hat-frames-places.test.ts` holds that a point a page answers outside the part of the frame that shows draws no hat.
`src/renderer/src/hats/hatActions.frame.test.ts` holds a card's words acted on through the frame (focus first, edit, bring into a card's box).
`src/renderer/src/plugins/frames/frameHatsAsk.test.ts` holds the window's questions to a page: numbering, a late or silent answer, and a frame that goes.
`tests/browser/card-hats-note-box.test.tsx` chucks a word in Annotate's note box.
`tests/e2e/cursorless-frame-hats.spec.ts` takes and chucks words by their hats inside a card, brings a word of the card and of the window into the card's text box, finds none over a password box, and, in a fill panel, shows hats over the first rows, moves them with a scroll inside the panel and takes a word there.
`tests/e2e/hats-view.spec.ts` joins a second app to a first mate as its window: one run reads and saves the first mate's Cursorless row, the other withholds `hats-settings` and expects the update-there words and no hats.
A window started again reads the row once more when its first mate answers (`rereadHats`, held by `hatsState.test.ts` and, through the store's return to reach, `store.reconnect.test.ts`).
A journey's launch (`launchApp`) saves the hats row off in the launched folder before the app starts, unless the journey passes `hats: true` or already saved a row, so a journey that does not test hats keeps its pixels and hit tests and the board counts no task.
A folder seeded at another schema is left unopened and its row is turned off through the app; a journey that starts a first mate on a folder before launching a window on it saves the row first, and a window joined to another first mate leaves that first mate's row alone.
`tests/e2e/cursorless-hats.spec.ts` starts with Cursorless on, turns it off and on again in Settings, hides and shows hats from command search, and takes, copies, brings, follows and chucks words by their hats with real keys under the default Vim preset.
It also scrolls the message by a line and expects each hat to stay, and, on a Mac, starts hat mode with a card's frame focused and expects the frame to hear no key.
