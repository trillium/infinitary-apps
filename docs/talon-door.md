# The Talon door

Talon's command client can drive Cursorless in Infinitary's window, as it drives it in VS Code: it writes a request in a folder, presses a key, and the window runs the command on the hat a person sees.
The door is part of Cursorless (`docs/hats.md`): while the Cursorless switch in Settings → Keyboard is off, no engine loads and every request is answered "Cursorless is off".

## The protocol

The folder, the files and the key are the ones Pokey's command server and AndreasArvidsson's talon-rpc define, so Talon's own client works once it names the folder.

| Part | What it is |
| --- | --- |
| Folder | `infinitary-command-server-<user id>` in the temp folder Python's `tempfile.gettempdir()` finds (`TMPDIR`, `TEMP`, `TMP`, then the system's). Talon names it by overriding `command_server_directory()` to `infinitary-command-server`. |
| Request | `request.json`: `uuid`, `commandId`, `args`, `returnCommandOutput`, `waitForFinish`. A request file whose modified time is more than 3 seconds from now is refused and nothing runs. |
| Key | F17 with Shift and Command (Control on Linux and Windows), pressed in the focused window. The window takes the key; no page hears it. |
| Response | `response.json`: one line ending in a newline with `uuid`, `error` (null when it ran), `returnValue` and `warnings`. The file is made first, exclusively, so a response Talon has not read yet is never written over. |

`src/main/commandServer/commandServerIo.ts` owns the files and `commandServerDoor.ts` the key and the order of a request: the main process reads it, asks the focused main window's page, and writes what the page answers.
The folder is made, and refused if another user or a link could write in it, at the first press of the key.

## What it answers

The page (`src/renderer/src/commandServer/runRequest.ts`) answers three ids, VS Code's own, so Talon's files need no change:

- `cursorless.command` runs a Cursorless command through the engine, with the full engine of `src/renderer/src/cursorless/`.
  A command's value comes back as `returnValue` when the request asks for it.
- `cursorless.toggleDecorations` shows or hides the hats, as `hats.toggle` does; `true` shows, `false` hides and no value flips.
  Hiding leaves Cursorless on, so "take air" stops working and "take line" keeps working.
- `cursorless.recomputeDecorations` measures the hats again.

Any other id is refused by name.

## The engine over the window

`src/renderer/src/cursorless/` is Cursorless's own engine, `lib-engine`, `lib-common` and `lib-sentence-parser`, copied at the commit `README.md` there names.
The window is one text editor (`src/renderer/src/hats/windowEditor.ts`) over the lines the hats scan reads (`docs/hats.md`, "What wears a hat"), and `windowIde.ts` is the IDE the engine runs in.
The engine's own hat allocator is not used: the overlay places the hats a person sees and hands them to the engine before each command, so a spoken hat names the hat that is drawn.
When hats are hidden the engine gets the lines with no hats.

Selecting, copying, scrolling and following work on any text a hat names.
Edits work only in a message box (`data-composer-field`), through the box's own edit, so undo and the draft see them as typing; on anything else, or on text that moved, the command is refused in words.
Actions that mean nothing on a window (break point, rename, git, snippets, fold) are refused in words by name.
Tree-sitter is not loaded, so language scopes such as "function" and "class" find nothing; the scopes that read text alone, such as line, token, word and sentence, work.
The pre-phrase signal is not read, so a hat is read as it is at the command, not as it was at the start of the phrase.

## A command that opens a box

Cursorless's `executeCommand` action runs an id and then puts the old selection back.
The id here is a window command's, run as command search runs it, so a command such as Annotate can open a box and focus it.
A selection put back after that is left alone when focus moved into a text box other than the one the command started in, so the cursor stays in the box the command opened (`cursorMovedIntoBox`).
A selection put back when focus did not move returns the cursor to the box it was in, as Cursorless does in VS Code.

## Pressing buttons

A command that presses a button runs as a person's press of it does.
The captain's answer for this feature is that every button may be pressed this way, merge buttons included, because a spoken command is the person's own voice.
This door is not `infinitary-axi window run`, which keeps refusing edits and the presses its own docs name (`docs/keyboard.md`, "From outside the window").

## Tests

`src/main/commandServer/commandServerDoor.test.ts` holds the files: the 3-second age, the one-line response, the lock and the key.
`tests/browser/cursorless-door.test.ts` runs the engine in a real page: taking a hat's word, refusing an edit on read-only text, chucking in a message box, hiding hats, and the cursor staying in a box a command opened.
`tests/e2e/talon-door.spec.ts` writes a request and presses the key in the running app.
