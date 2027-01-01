# The Talon door

Talon's command client can drive Cursorless in Infinitary's window, as it drives it in VS Code: it writes a request in a folder, presses a key, and the window runs the command on the hat a person sees.
The same door presses a card's button when its label is said ("Saying a button's label"), and answers the daily lock (`docs/daily-lock.md`).
It is open while the Cursorless switch or the Say card buttons switch in Settings → Keyboard, or the daily lock's switch, is on: with all off, the app makes no folder and the key is left alone.
With Cursorless off (`docs/hats.md`), a Cursorless command is refused in words and no engine loads; Talon's cheat sheet still opens its page ("What it answers").

## The protocol

The folder, the files and the key are the ones Pokey's command server and AndreasArvidsson's talon-rpc define, so Talon's own client works once it names the folder.

| Part | What it is |
| --- | --- |
| Folder | `infinitary-command-server-<user id>` in the temp folder Python's `tempfile.gettempdir()` finds (`TMPDIR`, `TEMP`, `TMP`, then the system's). Talon names it by overriding `command_server_directory()` to `infinitary-command-server` ("Talon's side" below). |
| Request | `request.json`: `uuid`, `commandId`, `args`, `returnCommandOutput`, `waitForFinish`. A request file whose modified time is more than 3 seconds from now is answered with its uuid and the reason, and nothing runs. |
| Key | F17 with Shift and Command (Control on Linux and Windows), pressed in the focused window. The window takes the key; no page hears it. |
| Response | `response.json`: one line ending in a newline with `uuid`, `error` (null when it ran), `returnValue` and `warnings`. The file is made first, exclusively, so a response Talon has not read yet is never written over; a request that finds one waits up to 2 seconds for Talon to read it. |
| Signal | `signals/prePhrase` in the folder: Talon's client touches it as a phrase begins. Its modified time is the signal's version (`engineHost.ts`). |

`src/main/commandServer/commandServerIo.ts` owns the files and `commandServerDoor.ts` the key and the order of a request: the main process reads it, asks the focused main window's page, and writes what the page answers.
The folder is made, for this user alone (mode 0700), when a window starts with either switch on and whenever one turns on, because Talon's client stops with "Communication directory not found" when it is missing, before it writes a request or presses the key.
A folder that another user, a link or the group could write in is refused: anyone who can write a request there can press the window's buttons.
Presses are answered in turn, so a command spoken while a slow one runs waits for it and is then answered, never dropped.
A command waits for the pages' next read and holds later reads until it ends; a `cursorless.recomputeDecorations` request measures again, answers once that read has landed, and holds nothing.

## Talon's side

`talon/` holds the Talon files for Infinitary, which a person copies into a folder of their Talon user folder, such as `~/.talon/user/infinitary/`; the app puts nothing in Talon.
Every one of them needs `talon/infinitary_app.py` beside it, and `talon/infinitary_cursorless.py` also needs Talon's community command client and cursorless-talon, as Cursorless in VS Code does; they change nothing in either.
`talon/infinitary_buttons.py` needs the same two,
and `talon/infinitary_cursorless.py` beside it,
which names the folder its request goes to,
and `talon/fork_infinitary_bare_hat_words.py`,
whose import it makes:
without that file beside it the card button words stop too.

- `talon/infinitary_app.py` declares the app `infinitary` once, and every Talon file for Infinitary matches `app: infinitary`.
  On a Mac it matches the release id `com.getinfinitary.infinitary` and the dev id `com.getinfinitary.infinitary.dev` that local and fork builds keep; on Windows `Infinitary.exe` and on Linux `infinitary`, the executable names the Windows and Linux packages give.
  Talon adds a person's own declaration of `infinitary` to this one, so both match.
- `talon/infinitary_lock.talon` says `visualized` to confirm the daily lock (`docs/daily-lock.md`).
- `talon/infinitary_cursorless.py` turns on the tags `user.cursorless` and `user.command_client` while Infinitary's window is in front and names the folder `infinitary-command-server`, as cursorless-talon's and the command client's own files do for VS Code.
  Every Cursorless command Talon knows, such as "take air", "chuck air" and "follow air", then goes to the Infinitary window in front.

- `talon/fork_infinitary_screen_steps.talon` says "screen steps" in Infinitary's window on a Mac, which presses the default key of the Screen steps command (`docs/keyboard.md`, "Screen steps"); a person who rebinds that key changes the line to the same key.

- `talon/fork_infinitary_bare_hat.py`,
  `talon/fork_infinitary_bare_hat_words.py` and `talon/fork_infinitary_bare_hat.talon` make a hat said alone click what it is on ("Saying a hat alone" below);
  they need `talon/infinitary_buttons.py` and `talon/infinitary_card_words.py` beside them.

- `talon/infinitary_card_back.talon` adds the words "card back" ("Going back to a card" below).

The folder's name is written in `talon/infinitary_cursorless.py`, in `talon/infinitary_buttons.py` and as `COMMAND_SERVER_NAME` in `commandServerIo.ts`, and the three change together.

A Talon file can also match the window's title, which names the view and tab the keyboard is in, such as `title: /^Infinitary - Conversation - Cards$/`, and run Next tab and Previous tab by name, which step that view's tabs (`docs/view-follow.md`).

### Going back to a card

Saying "card back" shows the last card the person used, and saying it again shows the one used before it (`docs/keyboard.md`, "Going back to a card").
The words press the default key of `cards.back`, ⌥⌘B, so they need `talon/infinitary_app.py` and neither Cursorless nor the command server, and a person who changes that key changes it in the file too.
The file matches a Mac only; on Linux and Windows the same command answers Ctrl+Alt+B.
`tests/talon-card-back.test.ts` holds that the key in the file, as a Mac reports it, runs the command.

## Saying a button's label

Saying the whole label of a button on the card in front, such as "not now", "allow for this task" or "chat", presses it.

Buttons are told and pressed only where the choice keys would press: not in the list view, behind an open dialog or command search, or while the card is working.

The window writes `talon-state.json` in the folder, for this user alone (mode 0600), whenever the card in front, its version, its buttons, the caret's place or the switch changes:

| Key | What it holds |
| --- | --- |
| `card`, `version` | The card the choice keys press and its version as `infinitary-axi card show` prints it; both null while no card can be pressed. |
| `buttons` | Each footer button a press would act on now, a note's Done or Got it and Chat included, as `id` and the `label` it shows. A button that is off is left out. |
| `typing` | Whether the caret is in a text field or a browser page, or in a card's or panel's frame that has not said its caret is outside a text field. |
| `cardButtonWords` | The Say card buttons switch; off, `buttons` is empty. |
| `bareHatClick` | Whether a hat said alone is the window's to click: the switch of Settings, Keyboard, Cursorless is on and so is Cursorless. |

`src/renderer/src/commandServer/talonState.ts` reads the buttons off the card as drawn and `src/main/commandServer/talonState.ts` writes the file, whole each time.
The file is removed when both switches are off and when the window closes.

`talon/infinitary_buttons.py` watches the file and, through `talon/infinitary_card_words.py`, fills the list `user.infinitary_card_button` with each label's whole spoken form, numbers and `&`, `%`, `+` said as words.
No other part of a label presses it.
A one-word label that is a word for a key, such as "look", "plus" or "delete", is left out so it keeps typing its key, and two different labels that sound the same are both left out.
`talon/infinitary_buttons.talon` matches `^{user.infinitary_card_button}$` in Infinitary's window while the list has a word, so a label wins over a one-word Infinitary command such as "chat" while its card is in front.

A said label sends the request `infinitary.pressCardButton` with `{card, version, button}`, and the window presses it as the choice keys do.
It refuses, in words Talon shows as a notification, when another card is in front, the card's version changed, the button is gone or off, two buttons on the card share the label, no card can be pressed, or the switch is off.
With Cursorless off too, the door is closed and nothing answers.
Three guards hold as for every request: only the door's key starts one, the folder is the user's alone, and a press needs the version Talon was told.

## Saying a hat alone

Saying one Cursorless hat and nothing else, such as "air", "bat" or "blue air", clicks the button, link, choice or text box its word is in, as "follow air" does.
The switch,
Click what a hat names when you say it alone,
is in Settings,
Keyboard,
Cursorless,
on by default and saved as its own row,
`settings.cursorlessBareHat`,
never inside the strict hats row (`src/shared/fork_bareHatClick.ts`).

`talon/fork_infinitary_bare_hat.talon` holds one rule, `^<user.cursorless_decorated_symbol>$`, in Infinitary's window with the tag `user.cursorless` and the tag `user.infinitary_bare_hat`.
Anchored, it takes one hat per utterance, so the special marks "this", "that", "up" and "down" and a spelled run such as "air bat cap drum" keep their meaning.
`talon/infinitary_buttons.py` turns the tag on,
as it turns on the card buttons' own,
only while `talon-state.json` says `bareHatClick` is true and `typing` is false,
so with the caret in a text field,
with the switch off or with no file,
the words do what they did before.
`talon/fork_infinitary_bare_hat.py` sends the request, and its words file, `talon/fork_infinitary_bare_hat_words.py`, holds the rule's condition and the request, with no Talon import.

The rule sends the request `infinitary.clickHat` with `{target}`, the hat as cursorless-talon names it, and the window answers in one of four ways:

- The control around the hat's word is pressed,
  as `follow` presses it (`pressControlAround` in `src/renderer/src/hats/doorPress.ts`,
  and the card page's own `follow` inside a card's frame):
  the answer is `{pressed: true}` and Talon does nothing more.
- The word is in a text box: the cursor goes to the word, as a click puts it there, and the answer is `{pressed: true}`.
- No control holds the word,
  or no hat is drawn there any more:
  the answer is `{type: <the hat's character>}`,
  as Rango's direct click answers `typeTargetCharacters`,
  and Talon presses that key,
  which the words pressed before the rule existed:
  "air" presses a,
  "one" types 1 and "dot" types a period.
- The switch is off, or the control is off or gone: the request is refused in words, which Talon shows as a notification.

The rule sits beside `<user.letter>` in `core/keys/keys.talon`,
`<user.number_prose_unprefixed>` under `user.unprefixed_numbers` and `<user.symbol_key>` of a person's Talon files,
which say the same words.
The rule matches in a narrower context (Infinitary's window, `user.cursorless` and the tag), so it wins over them there, and the type answer keeps their keys.
Rango's direct click is for browsers only and does not apply to this window.
The window answers the request with the Cursorless switch on only, and the file says so.
With the caret already in a text field when a request arrives, the window answers type at once and moves nothing, since the file can lag a focus change.

## What it answers

The page (`src/renderer/src/commandServer/runRequest.ts`) answers four ids for Cursorless, VS Code's own, so Talon's files need no change.
(`infinitary.pressCardButton` above is answered by `commandServer/talonState.ts`,
`infinitary.clickHat` by `commandServer/fork_clickHat.ts` over the engine's `followLink`,
and the daily lock's `infinitary.confirmDailyLock` needs no Cursorless.)
The four are:

- `cursorless.command` runs a Cursorless command through the engine, with the full engine of `src/renderer/src/cursorless/`.
  A command's value comes back as `returnValue` when the request asks for it.
- `cursorless.toggleDecorations` shows or hides the hats, as `hats.toggle` does; `true` shows, `false` hides and no value flips.
  Hiding leaves Cursorless on, so "take air" stops working and "take line" keeps working.
- `cursorless.recomputeDecorations` measures the hats again and answers once they are drawn, so a hat read after its answer is the one the next command names even when the cursor has just moved.
- `cursorless.showCheatsheet` opens the Cheatsheet page saved in Settings → Keyboard → Cursorless in the browser,
  as Open Cursorless cheatsheet does (`docs/hats.md`,
  "The cheatsheet"),
  and answers with the Cursorless switch off too,
  since the page needs no engine;
  with no page saved it is refused in words that say where to save one.
  `talon/infinitary_cursorless.py` overrides cursorless-talon's cheat sheet action in a context of `app: infinitary` and `tag: user.cursorless`,
  so Talon sends this request instead of asking for a local file the window never writes.

A `cursorless.command` whose action the support table marks as not here (`src/renderer/src/hats/cursorlessSupport.ts`) is refused by name before any text is read.

Any other id is refused by name.

## The engine over the window

`src/renderer/src/cursorless/` is Cursorless's own engine, `lib-engine`, `lib-common` and `lib-sentence-parser`, copied at the commit `README.md` there names.
The window is a set of text editors (`src/renderer/src/hats/windowEditor.ts`) over the lines the hats scan reads (`docs/hats.md`,
"What wears a hat"):
the window's own read-only prose is one,
each card's or panel's page is another of its own,
each block of code is another of its own,
and every text box another over its whole value,
so a message box with several lines,
one line or nothing in it all work as VS Code's editors do.
`windowIde.ts` is the IDE the engine runs in; it gives the engine each change a message box takes, so the cursor and selections follow the text.
A focused message box is the active editor.
A focus the engine does not edit is not stood in for by another box.
The engine's own hat allocator is not used: the overlay places the hats a person sees and hands them to the engine before each command, so a spoken hat names the hat that is drawn.
When hats are hidden the engine gets the lines with no hats.

Selecting, copying, scrolling and following work on any text of the window a hat names.
"Crown", "center" and "bottom" put the words a hat names themselves, not their paragraph's first line, at the top, middle or bottom of what each list holding them shows, less a reading margin (`bringIntoView`, `src/renderer/src/cards/cardFind.ts`), since one line of the window's text can be a whole paragraph (`revealRangeAt`, `windowEditor.ts`).
The words of a card's or panel's own page wear hats too,
and a command on one runs through that page's bridge (`hats-act`,
`src/renderer/src/hats/frameActs.ts`):
taking a word selects it in the page,
"follow" presses the control around it,
or puts the caret where a word of a text box is,
"crown",
"center" and "bottom" put it at the top,
middle or bottom of the page's own list and then of the card's body around it,
without moving focus,
"pre" and "post" put the caret of a text box there,
or on a card's read-only words the card cursor (`docs/keyboard.md`,
"Cursorless on the card cursor"),
and "chuck",
"change",
"bring" and a swap or move inside one box edit its words,
never a secret box.
Several edits of one box go last first, one act each, and the page checks every word against its read.
With a card's frame holding focus, a command that names the cursor is answered as "The fallback" says and the window writes nothing in the box; a hat names the card's words, and "bring" to one writes through the page.
With Cursorless uses the card cursor on, a take or point on the shown card body's read-only words starts the card's visual mode on them, and "pre" and "post" show the card cursor on the first character or the one right after the word, so the preset's keys carry on; with it off, or on any other card text, "pre" and "post" there are refused in words, since those words hold no caret.
A "change" removes the word through the page and gives the card's frame focus back, whose page puts the caret in the box.
A flash or highlight over a card's words is drawn over the rectangles the page measured (`hats-place` with an end), placed by the frame's position at each draw and dropped once the page reads again, so it never sits on other words.
A page that changed since the hats were drawn refuses in words.
A selection over two lines of a card's page is one visual selection when the lines are read-only words of the shown card's body,
a block of code's included,
and the switch is on;
with it off,
two lines of one block of code that names its language are selected as one in the page (docs/hats.md,
"Code scopes") and any other two lines are refused,
except for comment ("Comment is Annotate");
both hold where the window's own words sit between the two lines too.
One across the window's text and a card's page is refused in the engine's own words,
since the two are separate editors,
and "follow link" and "take link" find no link on a card's page,
since the page's own link scope is the window's alone.
Copying over several lines of a card's page reads only the card's words, and its flash lights only them, whatever the window draws beside them (`docs/hats.md`, "Code scopes").
It reads them in the page's own order, as a take does, so a copy down one column of a maximized card drawn in two columns holds none of the other column's lines.
Copying several targets joins them as VS Code does, so "carve air and bat" removes both and puts both on the clipboard.
A copy over several lines of the window's own text copies the words a take of the same range selects, line by line in reading order: every line of a block of code between its two ends, none of another column's or a card's page drawn between them, and none the page lets no selection hold, such as a thread line's time; its flash and highlight draw over those same words (docs/hats.md, "Code scopes").
A bring of such a range writes those same words into the box it brings them to, alone or joined with the other targets brought with it.
Get text of such a range answers Talon those same words, so a Talon action that reads a target's words, scout, call and a bring with focus where the engine does not edit ("The fallback") get them too.
Following presses the link or button the word sits in as a person's press: a task key, a link or a card's button answers as it does to a click, and a button that is disabled or gone is refused in words.
A card's first four choices wear no hat, since ⌘1 to ⌘4 press them (`docs/hats.md`, "Where hats are left out"), so a hat command reaches a card's fifth or later choice and its other buttons.
Cursorless's "link" (scope type `url`) on the page is the whole text of the link or button a word sits in, from its first word to its last, so "follow link air" presses a link that shows a name, a button, or an address with no dot such as `staging:8300`, and "take link air" selects the link's whole name.
A word in no link or button, and every text box, keeps Cursorless's own address pattern, as in VS Code: a written-out web address with a dot in it is a link there, and following one in plain text is refused in words, since nothing holds it to press.
Cursorless's "block" (scope type `paragraph`) ends at a blank line, and the page's text has none, so on the page it is the paragraph, bullet or other block a word sits in, across its bold words and links; a text box keeps Cursorless's own.
The window gives both scopes (`src/renderer/src/hats/windowScopes.ts`) through a hook in the copied engine that asks the host's own scope handlers before the engine's (`README.md` there).
A hat edit works in a message box (`data-composer-field`),
through the box's own edit,
so undo and the draft see them as typing,
and in a text box of a card,
through its page;
under `hatWrites` `every-box`,
the default,
it also writes any other text box of the window that is not secret.
On a secret box, under `message-boxes` in any other box, or on text that moved, that edit is refused in words.
An edit of a card's box leaves the cursor in the box the command began in, as a message box's edit does, and a "change" then puts the caret in the card's box.
A cursor command in a place the engine does not edit answers with the fallback instead.
Paste inserts what the clipboard held when the request began; the main process reads the clipboard for a paste alone, sends it to the page only for that command, and refuses a clipboard longer than 100,000 characters in words.
The page never reads the clipboard itself, and drops what it was sent when the command ends.
A snippet inserts its text through Cursorless's own snippet parser: each placeholder shows its default, a choice its first option, the selected-text variable the words of the range it wraps, and the cursor goes to the first placeholder.
Flash and highlight draw over the words they name; a highlight is measured again with each scan and as the page scrolls, and a line of the page that changed draws nothing, and the other lines still do, so it never sits on other words and a ticking line elsewhere does not remove it.
A selection may span lines of the page, so "take file" selects the page's whole prose and the blocks of code drawn between its lines, from the earliest place one of its lines starts in the page's own order to the latest place one ends, even where the page draws a list last item first.
The window has one selection, so "append", "append pre", "append post", a take of two targets, and "change", "pour", "drink" and a snippet inserted at two targets, named in a custom command too, are refused in words before any text changes.
An edit leaves the cursor where it was, moved by the text around it, in the box the command began in, and a put-back selection reaches only that box.
Actions that mean nothing on a window (break point,
indent,
outdent,
rename,
extract,
git and snippet making) are refused in words by name before the engine moves the selection,
and the status line says so (`docs/hats.md`,
"The status line");
the name is the person's own Talon word for the action when their file renames it (`docs/hats.md`,
"The cheatsheet").
"Append" is refused by the one-selection rule above.
Language scopes such as "function" and "class" work on a block of code that names one of the bundled languages (`docs/hats.md`, "Code scopes"); on any other words only the scopes that read text alone, such as line, token, word, sentence, pair and item, work.
A command that asks for the phrase's hats (`usePrePhraseSnapshot`) names the hats the overlay had drawn when the phrase began: the last placement drawn at or before the moment Talon touched its signal, kept for 30 seconds beside newer ones.
Every command of the phrase names them again as the window's text reads now: a hat in a message box moves with what was typed in the box since the phrase's last command and with each write the last command made, one write at a time, so a word between the two places of a move or a swap keeps its hat.
It is dropped when a change reached its word or joined onto it: the hat stays only where the engine's tokenizer still finds a word at that place (typing "max" after "beta" makes another word).
The window's text is measured again for every command, so words dictated a moment ago are there for a command that names no hat; "take that" and "follow that" reach text in a later phrase while it has not moved.
A command whose word has moved or been relabelled since is refused in words, so a hat never presses or selects another word or button than the one it named.

## Cursorless's actions as Infinitary's

Each action the engine asks its host for runs a window command on the card or task under the hat, as command search runs it, after that card is shown (`runOnTarget`, `src/renderer/src/hats/hatActionMap.ts`).
A press follows the press answer above: "follow" presses any button, a merge included.

| Cursorless word | Infinitary action |
| --- | --- |
| follow | the link or button around the word is pressed; a word of a text box gets the cursor there |
| follow split | `cards.show-browser`: the task's Browser tab beside the card; it does not navigate to the link |
| scout | `cards.find` with the words typed in |
| scout all | `panel:now/find`, with the words typed into the Tasks panel's find box; a panel that does not take them opens empty and the status line says so |
| reference | `cards.point-at`, and for words in a card's body that offers Point at, those words are the pick |
| define | `cards.show-info` |
| type deaf | the project of the task under the hat becomes the project the window shows (`projectFocus.pick`) |
| inspect | `cards.show-crewmate` |
| quick fix | `focus.card-actions` |
| hover | the label of the control under the hat, or its words in full when the window cuts them short, said in the status line; a word with none, and any word inside a card's page, is refused |
| fold, unfold | the `<details>` section the word sits in, in the window or in a card's or panel's page, closes or opens; otherwise the card's thread closes or opens, only in the word's own direction |
| crown, center, bottom | the word is scrolled to the top, middle or bottom |

The card and task a hat acts on come from the hat's own line: the card whose stage entry holds it, and the task a recorded task key in the selected words names, else the one key its line holds, else the card's task.
A card command on a hat outside every card is refused in words; a task view on a hat naming another task opens that task's own view: define its record, inspect its crewmate's work, the Browser tab its browser.
The commands of the card list (next, previous, go to, minimize all) run on a hat outside every card.
A hat outside a card names no card, and a task action there with no key to read is refused in words.

### Comment is Annotate

Cursorless's `comment` (`toggleLineComment`) opens Annotate on its target with the caret in the note box.
The target is a word, a range, a line or the current selection of a card's body: the card's page selects it and the note box opens, as Annotate's own button does (`annotate-selection` in the card's bridge).
Visual mode or the card cursor, when showing, ends with the words kept, so the box taking focus does not clear their highlight.
Reference picks its words the same way once Point at is on, and does not press Point at off when it is already on; a pick then turns it off, as every pick does.
A range across lines of one card, or the whole card, is selected in the card's page from its first line to its last (the bridge's `hats-act` take with an end line) and Annotate takes it as it takes one word.
A named block of code is a file of its own (`docs/hats.md`, "Code scopes"), so a range can run over its lines or over the card's other words, and one from prose into the block is refused.
Where Annotate cannot reach, which is every word outside a card's body, such as the conversation, a task row, a card's head or a text box, and a card that takes no Point at, `comment` is refused in words ("Annotate reaches the words in a card's body, and that text is not in one") and the status line shows them.

## Command ids

Cursorless sends a custom word as `executeCommand` with a command id and its target.
The id is a window command of the catalog or a panel's, run on the card or task under the hat after that card is shown, or an action's id.
Every action a person takes has an id: a setting or act of the app action catalog (`src/shared/actions.ts`) takes `action.<catalog id>` (`action.device-invite`), a window command keeps its own id, and every other act a person presses (card, task, chat, navigation, and the settings and device acts the catalog does not hold) is a row of `src/shared/uiActions.ts`, one id per act, named `action.<area>.<verb>`.
Only the crew's own calls, plumbing, and steps a press starts inside a sign-in, a setup or a dialog have none.
A task action (`action.task.start`, `.queue`, `.drop`, `.pin`, `.interrupt` and the like) runs on the task a recorded task key in the hat's words names (a key-shaped word like UTF-8 that names no task does not count), otherwise the card's task, through the same calls the record's buttons make.
An action that needs words, a choice or a file a spoken id does not carry (a reply, a catalog line's value, an attachment) has its id so a word can be tied to it, and is refused in words until it can run (the window knows a catalog id only by its `action.` start, so an `action.` id with no row, a catalog line or a misspelling, is answered that it cannot run from a spoken command because it needs words, a choice or a file, or is not a command); a control the page draws where it is (a link, a settings exit) is refused in words that point at its own hat.
The card's page and the section under the hat run from their id.
An id that is neither is refused with the window's answer.

`src/shared/uiActions.test.ts` reads the contract (`docs/contract.json`) and refuses a request channel that has no catalog line and no row in `uiActions.ts`, whose contract effect is not read, and that is not listed in `src/shared/uiActionsNot.ts` (the crew's own calls, the plumbing a press starts, and the sign-in, key and consent steps a spoken word does not run), so a new action comes with its id.

## The fallback

When the cursor is not in an editor the window edits, a command whose target or destination is the cursor is answered with a fallback, as VS Code's command server does for its find box.
Talon's cursorless-talon already types that fallback where the cursor is.
The window does not type it, and neither Talon nor the engine is changed.

`getFocusedElementType` in `engineHost.ts` reports the focus when the request runs.
The page with no text box focused, a message box (`data-composer-field`, which an Annotate note box also carries), a password box, and a focused checkbox, radio, button or file input are `textEditor`, so the engine edits them, and a password box, which it never edits, is handed to no one to type in.
A text entry that is not a message box or a password box, including a time or datetime-local field, a card's or panel's frame, and any focus inside a task browser's page (`data-browser-page`) are `other`, so the engine returns the fallback.
A frame that is not in a card or a panel stays with the page.
Settings → Keyboard's "Type at the cursor in input boxes" turns the fallback off: the window then reports no focus, and the first mate changes it through the `hats-type-at-cursor` line.
A command at the cursor in a plain text box of the window is then the engine's own, which writes there under `hatWrites` `every-box` and nowhere under `message-boxes`.
The switch is its own row (`type-at-cursor`, read with `inf:settings:type-at-cursor:get`), written only while off and never a key of the hats row, so an older build reads the hats row as before.

The commands that fall back are bring, change this, paste, chuck this, take line, wrap and call.
A command that names the cursor another way, such as bring after this, is refused in words: "Naming the cursor that way has no meaning on Infinitary's window".
While focus is other,
and for a password box,
the active editor is an empty one that refuses edits in words (`WindowIde.activeTextEditor`),
so no command is ever a write into the nearest message box;
a focused plain text box is its own editor and is written under `hatWrites` `every-box`,
as above.

Scout (`findInDocument`) runs Find in this card (`cards.find`) as the window's own command and then gives it the target's words, focused and selected as ⌘F leaves Find's words.
Wherever Find in this card is refused, as with no card shown, on a panel's card, on a task's Browser tab or with Settings open, scout is refused in Find's own words, such as "No card is shown", so no Find is left open for the next card to show with the words in it.
Scout all (`findInWorkspace`) runs the tasks panel's find (`panel:now/find`) with the target's words.

## Empty boxes

An empty text box wears a hat that names the box (`docs/hats.md`, "Empty boxes"), so "take" with that hat puts the cursor in it, and pre, post and follow do the same.
Its token is the empty spot at offset 0 of the box's editor, so copy gives nothing and leaves the clipboard alone, and chuck and change remove nothing.
A bring to the hat writes every text box but a secret one,
which is take only,
while `hatWrites` is `every-box` (the default);
under `message-boxes` it writes only a message,
note or card box,
and any other box refuses in words that name the two steps,
take its hat,
then bring air,
which the fallback types.
An empty box is never a cursor command's nearest editor; "follow" on a card's empty box puts the cursor in it, as take does.

## A command that opens a box

Cursorless's `executeCommand` action runs an id and then puts the old selection back.
The id here is a window command's, run as command search runs it, so a command such as Annotate can open a box and focus it.
A selection put back after that is left alone when the window command itself moved focus to a text box, a button, a card or a menu (`noteBoxOpened`), so focus stays where the command put it.
An edit that focuses the message box it writes in is not such a command, and a selection put back when no box was opened returns the cursor to the box it was in, as Cursorless does in VS Code.

## Pressing buttons

A command that presses a button runs as a person's press of it does.
The captain's answer for this feature is that every button may be pressed this way, merge buttons included, because a spoken command is the person's own voice.
A card's first four choices are the exception: they wear no hat, so a Talon command reaches them by pressing ⌘1 to ⌘4, and a hat presses a fifth or later one.
`infinitary-axi window run` (`docs/keyboard.md`, "From outside the window") runs a window command by its id and is unchanged; this door runs Cursorless commands by what a spoken hat names, presses the control that holds the word, and presses a card's button by its label.

## Tests

`tests/talon-card-buttons.test.ts` runs the Talon files' Python on a state file: the spoken forms, the labels left out and a folder another user could write in.
`tests/e2e/talon-card-buttons.spec.ts` reads the file the app writes for an approval card and a note, presses by the words made from it and is refused for a redrawn card, another card, an off button and a missing one.
`tests/fork_talon-bare-hat.test.ts` runs the bare-hat Talon files' Python: when the rule is on, the request it sends and the key it presses after a type answer.
`tests/browser/fork_bare-hat-click.test.ts` runs `infinitary.clickHat` in a real page:
a button's word pressed,
the cursor put in a text box,
plain text answering type with focus kept where it was,
and the switch off.
`tests/e2e/fork_bare-hat-click.spec.ts` sends the request to the running app, with the Settings switch turned off and on.
`src/main/commandServer/commandServerDoor.test.ts` holds the files: the 3-second age, the one-line response, the lock and the key.
`tests/browser/cursorless-door.test.ts` runs the engine in a real page:
taking a hat's word,
refusing an edit on read-only text,
change,
chuck line,
bring and carve in message boxes of one line,
several lines and none,
paste,
following a button,
following and taking a link,
a button and an address with no dot by "link",
a written-out address in a link,
in plain words and in a message box,
"take file" over two paragraphs in either drawing order,
"take block" on the page and in a message box,
the phrase's hats,
flash,
highlight,
snippets,
hiding hats,
the cursor staying in a box a command opened and coming back to its box when none was opened,
highlights that outlive a change of text,
each focus kind and the fallback it answers,
a cursor named another way refused without a write into the nearest box,
scout asking the window for Find in this card,
a bring with the cursor in a password box writing nothing in it or in a message box nearby,
a bring with the setting off typing nothing for Talon,
writing into no box under message-boxes and at the cursor in a plain box under every-box,
and crown,
center and bottom putting a word of a long paragraph at the top,
middle and bottom of its list.
`tests/browser/fork_cursorless-door-empty-boxes.test.ts` holds an empty box's hat:
take and follow put the cursor in it,
copy gives nothing and leaves the clipboard alone,
bring writes a message box or,
under the default every-box,
a plain box,
a secret box refuses,
the refusal names take then bring air,
which the fallback types,
an empty box is never the nearest editor while focus sits on a button,
a bring of an empty box's hat to the cursor in a message box or a plain box leaves that box as it was,
and with the empty-box switch off a bring at the cursor in an empty plain box writes nothing.
`tests/browser/cursorless-action-map.test.ts` runs comment on a card's word, on a range across lines, on the whole card, on the current selection, a second comment while a note box is open, and where Annotate cannot reach, fold and unfold in both directions, the mapped actions, scout all with its words, hover, the card and task a hat names, a command id on a task and its refusals, and the status line's words through the engine.
`tests/browser/cursorless-scout-find.test.tsx` sends scout to the whole window as Talon's ask arrives from the main process: with no card shown it is refused in Find in this card's own words, the card that comes up next shows no Find, and on that card scout opens Find with the hat's word focused and selected.
`tests/browser/cursorless-door-cards.test.ts` runs a card page's words through a stand-in page: take, follow, crown on a whole line and on a word, caret, chuck and change, several chucks of one box last first, a read-only caret refused, a scroll keeping focus, a change giving the cursor back, the rectangles of a flash following the frame, and a change at two words refused before the page receives an edit.
`tests/browser/cursorless-cheatsheet.test.ts` runs every action of the support table through the engine.
`tests/e2e/talon-door.spec.ts` starts the app,
finds the folder already made,
then writes requests and presses the key:
a take,
a command that opens the message box,
a line,
a refused edit,
a follow on a button of the window and on a card's Approve and Merge buttons,
each a card's fifth choice,
which keeps its hats,
"follow link" and "take link" on a link that shows a name and one to an address with no dot,
"take block" across that link,
"take file" from a button of the page,
"follow link" on a card's two-word button,
crown,
center and bottom on a word of a long card's body,
less its reading margin,
a phrase over the real signal file after words were typed,
the toggles,
a real window command,
command search,
that opens a box from the message,
and a bring with the cursor in a card's find field whose fallback is read from `response.json`,
and a take on a card's word that starts visual mode,
which Shift-Right then moves (the drawn caret advances).
`tests/browser/cursorless-card-cursor.test.tsx` and its Emacs and switch-off files hold the same take, pre and post in the real window (docs/hats.md, "Tests").
After it or a command moves the cursor or focus, or it scrolls, it asks for a recompute before it reads a hat, as a person reads the hats drawn after the move.
