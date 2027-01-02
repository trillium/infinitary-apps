# Cursorless hats

Settings → Keyboard has a Cursorless group.
Its switch is on by default in every home and a person turns it off in Settings: while it is off no word is measured, no hat is drawn, no key answers and the keyboard is not recorded, so the window behaves as it did before.
Turned on, a hat sits over one letter of each word the window shows, except in Settings, where only what a person can press or pick wears one, and on the few words that wear none anywhere, such as a card's first four choices ("Where hats are left out"), and a person names a word by its hat, as in Cursorless for VS Code.
The group copies VS Code's Cursorless settings (cursorless-dev/cursorless at 3c77c47, `packages/app-vscode/package.json`).

## The setting

`src/shared/hats.ts` owns the model and the saved row (`hatsSettingsSchema`).
The row is `settings.hats`, read and written through `inf:settings:hats:get` and `inf:settings:hats:set`, and pushed whole on `inf:settings:hats` after every write, so every window agrees.
A window that views another Mac's first mate reads and saves the same row, asked of a first mate that lists `hats-settings` (`docs/view.md`).
The first mate reaches it through the `hats` line of the action catalog (`src/shared/actions.ts`),
with the value `{ enabled?, showOnStart?, stability? }`,
and reads Hat stability greedy until one is saved;
a panel reads it through `settings.current`'s `hats` name,
which delivers `{ enabled, colors, shapes }`,
the colors and shapes that are on.
A row an older or newer build wrote that this build cannot read is the defaults, which have the switch on.
Type at the cursor in input boxes is a row of its own (`type-at-cursor`, `inf:settings:type-at-cursor:get` and `:set`, the first mate's `hats-type-at-cursor` line), never a key of this row, so older builds read this row as before; a window re-reads it on every push of the hats row and hides its Settings row where the home cannot answer it.
Hat stability is kept in a row of its own, `settings.hats-stability`, and joined into the hats row as `stability`, so a build from before it still reads the hats row it strictly knows; a view or first mate without the change `hats-stability` is neither sent the field nor asked to save it, and a hats row written without it keeps the saved pick (`src/shared/contract-changes/hats-stability.md`).

| Row | VS Code's setting | Default |
| --- | --- | --- |
| Cursorless switch | none: Infinitary's own | on |
| Cheatsheet page | none: Infinitary's own | no address |
| Show hats at start | `cursorless.showOnStart` | on |
| Type at the cursor in input boxes | none: Infinitary's own | on |
| Hat colors | `cursorless.hatEnablement.colors` | blue, green, red, pink, yellow |
| Hat shapes | `cursorless.hatEnablement.shapes` | none beyond the plain shape |
| Hat size | `cursorless.hatSizeAdjustment` | 0 percent |
| Hat height | `cursorless.hatVerticalOffset` | 0 percent |
| Hats on empty boxes (`emptyBoxes`) | none: Infinitary's own | on |
| A box with no hint (`noHintBox`) | none: Infinitary's own | name |
| Where a hat may write (`hatWrites`) | none: Infinitary's own | every box |
| Line height for hats | none: Infinitary's own, this Mac's look | on |
| Cursorless uses the card cursor | none: Infinitary's own, this Mac's look | on |
| Word separators | `cursorless.wordSeparators` | `_` |
| Hat stability | `cursorless.experimental.hatStability` | greedy, where VS Code's is balanced |

VS Code's other Cursorless settings stay at their defaults: penalties, redraw delay, theme colors and keyboard mode.

Word separators are a saved row of their own,
`settings.cursorlessEngine` (`src/shared/cursorlessEngine.ts`),
read and written through `inf:settings:cursorless-engine:get` and `:set` and pushed whole on `inf:settings:cursorless-engine`,
never keys of the strict `settings.hats`,
for the same reason as the Cheatsheet page ("The cheatsheet").
That row is not strict, so a key a later build adds is dropped instead of resetting the row, and a row that cannot be read is VS Code's default.
A separator is one character that is not a space; the Word separators field reads each character typed, with or without spaces between them, when it loses focus or takes Enter, and shows them with a space between.
A separator joins words into one identifier, so with `-` among them `alpha-beta` is one word under one hat, as in VS Code.
The window hands them to its copy of the engine as the engine's own configuration whenever the row changes, whether or not hats show (`configureEngine` in `hatAllocator.ts`), so the hats and a spoken command's words split identifiers the same way, and a command spoken while hats are hidden splits them as saved too; until the row is read the window places hats with VS Code's defaults and places them again once it is.
The first mate reaches them through the `cursorless-engine` line of the action catalog, with the value `{ wordSeparators }`; a panel granted that line may change them on the captain's own click, as it may the hats row, and cannot read them (`src/shared/panelChanges.ts`, `src/shared/panelSettings.ts`).
A window that views another Mac's first mate asks the first mate for them, and says to update there when the first mate does not list `cursorless-engine-settings`.

Hat stability says how readily a word gives up its hat as the cursor moves: greedy gives the words nearest the cursor the cheapest hats every time, balanced keeps a hat unless a much cheaper one is free, and stable keeps every hat it can.

## Show or hide hats

`hats.toggle` is VS Code's `cursorless.toggleDecorations`.
It hides the hats and leaves Cursorless on, so hat mode refuses while they are hidden and the Settings switch stays on.
Turning the switch on shows the hats when Show hats at start is on.
It has a key on a Mac (⌃⌥H) and none on Linux and Windows, where command search runs it; it refuses in words while the switch is off.
`window run` runs it, since it only changes how the window looks.

## Line height for hats

A hat sits on the top edge of its word's text box, the font's ascent and descent, so where lines are set closer than the text box and a hat, it covers the descenders of the line above, and on a card's tight title the letters themselves.
Line height for hats, on by default in every home, spaces the window's lines apart while hats show, so each hat sits between its word and the line above.
It lives in the Cursorless group but is part of this Mac's look (`hatsLineHeight` in `src/shared/preferences.ts`, `docs/saved-data-compatibility.md`), not of the hats row, so an older build or a view that does not list `hats-line-height` never meets it.
The core keeps it in a row of its own, `hats-line-height`, written only while it is off.

While Cursorless is on, hats show and the setting is on, the overlay (`src/renderer/src/hats/hatsLineHeight.ts`) measures the text box of each type face the window sets words in (`--font-ui`, `--font-text`, `--font-mono`, which a person may change, `docs/fonts.md`) before every scan, and sets `--hats-leading` on the document's root with the mark `data-hats-line-height`, whose value is that line height, so one attribute says that the lines are spaced and how far.
The spacing has an effect of its own, apart from the scan, so entering hat mode or changing Hat size or Hat height only updates the value and never takes the spacing away between scans.
A text box that sizes itself in pixels, the message box, a card's reply and the Crewmate tab's box (`docs/composer.md`), watches that mark and measures its draft again, so a draft keeps every line in view as the spacing turns on or off.
Such a box refits from its watch of the mark, and a height it sets is no change the scan's watch sees, so a round that moved the lines, by changing the spacing or ending it, waits one microtask, until that watch's callback has run, and reads the draft's words where they end up.
`hatLineHeight` in `src/shared/hats.ts` works it out as a multiple of each line's font size: the tallest text box, the hat's size at Hat size (never less than a usual hat, so lines never draw closer), the Hat height lift when it is raised, and a tenth of the font size for the whole pixels the overlay rounds the hat to.
`hats.css` then sets every element of the window's own document to that line height, and the type tokens `--leading-body` and `--leading-tight` with it; an element whose own style fixes its line height, such as a button's or a key cap's, keeps it, so a control's size does not change.
Hidden hats, Cursorless off or the setting off remove the mark, and the window has its own spacing again.
A card's or a panel's frame is a page of its own, which the window's style does not reach, so the window sends the same line height with every `hats-read`, and its bridge sets it on the page's lines and the page's type tokens before it reads them; an element whose own style fixes its line height keeps it, as in the window ("Cards and panels").
A drawing (`svg`), where no hat is drawn, keeps the page's own line height and type tokens, which the bridge reads before its sheet goes in, so words sized to fill a drawing's box stay inside it.
Hidden hats, Cursorless off or the setting off send `hats-space` with no line height to every page, and the page has its own spacing again.
A page sets its words in the window's own faces (`docs/fonts.md`, a frame's document carries the fonts of its birth), so the window's multiple fits them.

The Settings switch sits under Show hats at start and is greyed while Cursorless is off.
`hats.line-height`, Turn line height for hats on or off, flips it from command search or `infinitary-axi window run`, which a voice program can call (`docs/keyboard.md`, "From outside the window"); it has no default key, and refuses in words where `hats.toggle` does.
The first mate turns it with the `hats-line-height` line of the action catalog, `{ on }`.

## What wears a hat

`src/renderer/src/hats/hatTargets.ts` reads the window's own document as lines of text, and a line is the unit Annotate lights: a paragraph, a bullet or a table row, across bold words and links, never one text node.
The nearest ancestor that is not inline groups the text, a table row joins its cells with a space, a preformatted run and a text box's value are cut at each newline, and a button, a flex item or an inline-block stands alone.
The lines run in reading order (`inReadingOrder`): down the window a row at a time, and along each row left to right, or right to left in a right-to-left language.
Lines whose first words' middles are less than half the smaller font size apart share a row,
so a card thread's speaker mark,
set a pixel lower in a smaller font beside its message,
comes before that message in a take,
a copy,
a bring,
get text or a highlight.
A text box's value is laid out by a hidden mirror as the box does, placed as far up and to the side as the box is scrolled, so a word is measured where the box draws it.
A one-line box cuts its words off inside its padding, so only the words between its paddings wear hats (`fieldSight`).
A line that is partly scrolled out of view keeps only its visible span.
That span is found by halving the line and passing over each half out of sight (`shownEdge`),
not by measuring each character:
one pasted address can be thousands of characters long.
Text clipped by an ancestor that hides or scrolls its overflow, such as a row cut by an ellipsis or a pane scrolled past its edge, keeps only the part that shows, and a message box's words under another layer, such as command search, wear no hat.
A part the window has made inert wears none,
such as command search while it fades out after it closes:
a click passes through it,
and so does the scan's test of whether a word shows,
so its words would keep hats over the place it leaves.
Another part of a word's own control laid over it does not hide it: a theme tile's unseen radio covers the tile, and its name still wears a hat.
Text in a card's or panel's frame wears hats through the bridge ("Cards and panels").
A text node whose paragraph, bullet or row is out of view is skipped before any line of it is measured.
A scan keeps at most `HAT_SCAN_LIMIT` lines that show in the window and runs again, a moment after the page changes, scrolls or resizes.
A change the overlay itself makes (its hats, its mirror) never starts a scan.
The lost-focus fallback (`guardLostFocus`) ignores those changes too, through `isHatsOwnMutation`, so a scan never lands focus or draws frames of its own.

## Empty boxes

Each visible empty text box (an input or a textarea) wears one hat that names the box itself, so `take <hat>` puts the cursor in it (`fork_emptyBoxes.ts`, `hatTargets.ts`).
Settings → Keyboard's "Hats on empty boxes" (`emptyBoxes`,
on by default,
and the first mate's `hats-empty-boxes` line, which also sets `noHintBox` and `hatWrites` below) turns these hats off in the window and in cards;
a scan then reads no empty box at all (`emptyBoxMode` in `src/shared/hats.ts`,
`off` to a page's bridge).
The hat sits over a letter of the first word of the box's hint (its placeholder),
measured where the box's `::placeholder` style lays the hint out,
centered as in the message box too,
and placed by the same allocator among the other hats:
the scan hands the allocator the hint as the box's text,
and afterwards the hat's token is the box's empty spot,
offset 0 of its `BoxEditor` (`nameEmptyBoxes` in `hatAllocator.ts`).
Hint words are never text, so copy gives nothing, and a hint hat is dropped once the box holds text, whose own words wear hats; `take file` and `post file` already name the whole box.
`noHintBox` says what a box with no hint shows:

- `name` (the default) shows the box's accessible name (its label or aria-label), dim inside the box and drawn by the overlay only while hats show, with the hat on it;
- `tag` shows a one-letter tag at the box's left edge wearing the hat;
- `bare` gives that box no hat.

Take, pre, post, follow and hat mode's default key put the cursor at the empty spot; chuck and change have no word there, so hat mode refuses them in words and the Talon door removes nothing.
A secret or read-only box gets a hat for take only, and its value is never read; a disabled box wears none, since it cannot take the cursor.
`hatWrites` says where any write may reach, spoken or by hat mode: bring, chuck and change (`boxWriteRule` in `windowEditor.ts`):

- `every-box` (the default) widens the message box's own edit (`editAnyBox`) to every text box but secret ones, which stay take only;
- `message-boxes` writes only in a message, note or card box, and refuses any other in words that name the two steps, "take its hat, then bring air".

With no saved answer it reads as `every-box`.
The switch and both answers are kept in a row of their own beside the hats row,
so an older build reads the hats row as before,
and a view without the change `hats-empty-box-answers` is neither sent them nor asked to save them (`docs/saved-data/fork_hats-empty-boxes.md`).

A card's or panel's box wears the same hat through the bridge ("Cards and panels"), under the same secret rule.

## Following a scroll

The overlay is one layer over the whole window, so a hat is drawn at the window point where its letter was measured, and a scan comes only a moment after a scroll.
Between scans the browser moves each hat in step with its word, as part of the scroll itself.
When a round measures a hat it notes what the word moves with,
the element its text is in,
a text box,
or a card's or panel's frame,
and the scrollers that carry it,
each with its scroll at that moment (`src/renderer/src/hats/fork_hatsFollow.ts`).
The overlay has a track for each scroller (`src/renderer/src/hats/fork_hatTracks.ts`):
a hat is drawn on it where its word is in the scroller's whole content,
and a scroll-driven animation moves the track by the scroller's scroll,
on the thread that scrolls,
so a hat and its word move in one drawn frame however busy the page is.
A track sits inside the track of the scroller around it and is cut to its scroller's box, with room above for the hats of the first line.
The tracks are in the overlay's shadow tree and the hats are slotted into them,
so the hats stay one flat list in the overlay,
and the animations,
which never finish,
are not among `document.getAnimations()`.
The tracks come before the overlay's other contents,
so hat mode's line and a refusal's words cover the hats under them.
On every scroll event the overlay adds what else moved a word since its measure,
such as a header that started to stick,
a one-line box that scrolled its value or a row that grew,
and hides a hat whose letter's middle left the window or a box that cuts its word,
such as the pane it scrolled out of or the text box it scrolled past.
The name or tag in an empty box moves and hides with the box's hat.
A browser without scroll timelines, which may show the web view, moves every hat on the scroll event alone, so there a hat can trail its word for a frame or a few.
A hat whose word's element left the page hides until the next scan, since its word is gone: a long list stops drawing rows far outside its box (`docs/renderer.md`, "Long lists").
A header that sticks while the words under it scroll keeps its hats where they are, since its text did not move.
The hats keep their letters through the move, so hat mode's frozen hats and the hats of a running Talon command move too, and a key still names the word it named.
The scan that follows gives hats to the words that came into view and draws every kept hat where the move already had it.
A scroll inside a panel's own page happens in another document,
which the window cannot read,
so those hats stay where they were until the page's `hats-moved` message starts the next round ("Cards and panels");
a card's page grows to its words,
so scrolling a card scrolls the window and its hats move with it.
A word scrolled under a header that sticks inside the same pane keeps its hat over the header until the next scan, which tests what covers each word.

## Where hats are left out

Settings is for picking, not reading, so a hat there sits only over what a person can press or pick: a tab, a button, a link, a summary that opens a section, and a label that names a control, such as a theme tile, a hat color's box or a card size.
A row's title, its description and a section's label wear none, and a text box keeps its hats.
Each of those hats is one `follow` presses, so following a theme tile's hat picks that theme.
A region marked `data-hats-only-controls` keeps hats to its controls this way (`wearsHats` in `hatTargets.ts`); both Settings screens, the desktop's and a phone width's list, carry the mark, and so does the top bar while Settings shows, so its title wears none, and the controls are the ones `follow` presses (`CONTROLS` in `doorPress.ts`).
Everywhere else every word wears a hat, a card's above all, since a card is read and annotated word by word, and so does a card's own page.
A few words wear none anywhere (`BARE_WORDS` in `hatTargets.ts`).
A card's first four choices, a note's Got it or Done among them, carry `data-card-choice`, the index ⌘1 to ⌘4 press them by, so a hat there would only repeat a command: their labels and key caps wear none.
The order counts a quiet action, such as Explain more, after the other choices (`choiceOrder`), so on a card with three or fewer other choices it carries a key and wears none too.
A fifth or later choice has no key and no such mark, so it keeps its hats.
The word Working wears none where it says someone is busy: the first mate's line above the message box, its line in the conversation, a call's chip, a crewmate's state word, and a pressed button's Working… while its press is in flight, when the button is busy and disabled.
Talon reads the same lines, so a Cursorless command finds none of these words, and no static Settings words either.

A browser's web-view page draws no hats and refuses `hats.toggle` and `hats.take` in words: the web view answers the key recording with a bare answer and never sends the keys back, so no hat could be named and Escape could not leave hat mode (`docs/web-view.md`).
The Cursorless group still shows in that page's Settings, since the row is saved for the whole home.
The Cursorless engine loads only once the switch is on: the overlay is a lazy chunk the window fetches when the saved row reads on.

## Allocation

The allocator is Cursorless's own, vendored with the rest of its engine from cursorless-dev/cursorless at 3c77c47 (MIT) in `src/renderer/src/cursorless/` (`README.md` there names what was kept and changed).
Talon can run Cursorless commands on those hats (`docs/talon-door.md`).
A spoken command whose target or destination is the cursor, while the cursor is in a text box the engine does not edit, a card or panel frame, or the task browser's page, is answered with Cursorless's fallback, which Talon types in that box (`docs/talon-door.md`, "The fallback").
A password box never takes typed words, and Settings → Keyboard's "Type at the cursor in input boxes" (on by default) turns the fallback off.
With it off, a command at the cursor in a plain text box of the window is the engine's own, which writes there under `hatWrites` `every-box` and writes nothing under `message-boxes`.
Scout opens the card's find with the named words, and wherever Find in this card is refused it is refused in the same words.
`src/renderer/src/hats/hatAllocator.ts` is the Infinitary IDE adapter:
it joins the window's own read-only lines into one text editor,
makes each card's or panel's page an editor of its own ("Cards and panels") and each text box an editor over its whole value (`windowEditor.ts`),
and ranks the words from the cursor,
as VS Code ranks them from its editor's:
the caret of the text box that holds focus,
whose words rank first while it shows any of them,
so the words being typed keep their hats when a panel's words answer later,
the cursor a focused card's or panel's page reports,
the card cursor that a pre or post or the card's keys put on its words while focus stays on the card,
or the window's own selection;
with none of them,
the start of the line nearest the focused control or the middle of the window.
A cursor that moves, or a focus that moves, ranks them again.
It runs `allocateHats` with the stability Settings picks, greedy by default, so the words nearest the cursor wear the cheapest hats each time it moves.
Under balanced or stable a hat stays on its word while the page changes: each page line has a slot, a number that belongs to the run of its paragraph, bullet or row it came from (`slotFor`; a button or chip inside a paragraph splits it into runs that each keep their own identity), not to its place among the lines in view, and the old hats move to where their lines' slots are now before each allocation (`movedWithLines`), so scrolling keeps every hat, and when the text of a node changes the slots of the lines after the edit follow their lines (`carried`); a text box's offsets are its own text's, so scrolling keeps every hat there too, and an edit moves the box's old hats by the edit before the next allocation (`movedByEdit`), so the hats after it stay on their words.
A message box that shows none of its text or hint,
because a card or command search covers it or it is scrolled away,
is still an editor a command can write in,
and wears no hats;
its hat is parked like a word's that left the scan.
A word that leaves the scan for a moment,
as the window's words and a card's or panel's do while command search covers them,
counts the hat it wore as its old hat when it comes back within 30 seconds (`parked`),
unless a word that stayed wears that hat now:
the stability treats it as a word that never left,
so with the cursor where it was,
closing command search leaves each word the hat it wore before,
and starting hat mode from it moves no hat that starting hat mode with its own key would not;
hat mode's own start can still change some words' hats (FORK-2186).
The hats a round draws before the pages answer leave that state alone (`interim`), so a window word back first never takes a hat a page's word parked.
A text box's word whose box's text changed meanwhile comes back as a new word.
A Talon command that selects a line made of several pieces,
such as a link inside a paragraph,
selects from the first piece to the last (`windowEditor.ts`);
a line of a card's own page is read by its bridge,
and a Talon command on such words goes through that page (`docs/talon-door.md`);
a command's own cursor stays on a line of the window's own text,
or in a card's block of code while the card's cursor is in it.
A hat is a style over one character of a word: grey with no colour, or a colour and a shape when they are on, costing one point each.
The engine ranks words by their distance from the cursor and gives each the cheapest style that is free over one of its characters, by penalty first; among equal penalties it avoids a word's first letter.
A character no key names is left without a hat.
The allocation is frozen while hat mode is on,
so a hat keeps its word and letter under the keys:
hat mode first reads the page as it is now,
holds the keys it records until that read lands,
then runs them in order against the frozen hats.
Until then a card's or panel's hats are still those of its last read ("Cards and panels"),
and the window's hats are placed again once the pages answer,
so the frozen hats can give a hat drawn before that to another word.
The overlay carries `data-hats-frozen` from the moment that read lands until hat mode ends, so a journey reads a hat only once the keys will meet it.

## Hat mode

`hats.take` starts it, from ⌃⌘H on a Mac or from command search anywhere.
It records the window's keys (`window.infinitary.keyboard.record`), so no key reaches the control under it and focus does not move, and it stops recording when the mode ends.

1. Type the character a grey hat sits over.
   On a layout without Latin letters a letter is the physical key's, as for every key (`docs/keyboard.md`), and a symbol typed with Option or AltGr names the hat over that symbol (`hatKeyOf`).
   For a coloured hat, first hold ⇧ with the colour's letter (`HAT_COLOR_KEYS`), then for a shaped hat ⇧ with the shape's letter (`HAT_SHAPE_KEYS`), then the character.
   The two letter sets never share a letter, and the legend under the status line names each colour and shape that is on.
2. Hold ⌃ with an action's letter first to change what the hat does (`HAT_ACTION_KEYS`):
   the default takes the word,
   ⌃C copies it,
   ⌃B brings it into the text box that had focus,
   ⌃P points at it,
   ⌃O follows it by clicking its link or button,
   ⌃X chucks it and ⌃G changes it.
3. Backspace takes back a key and Escape leaves.

Chuck,
change and bring write,
so they work only in a text box that can be edited:
a message box (a field marked `data-composer-field`,
which includes the Annotate note box),
a text box inside a card,
and under `hatWrites` `every-box` any other text box.
They refuse in words in any other field (every one under `message-boxes`),
in a secret field (a password,
one-time code or card-number box),
in a read-only or disabled box,
in read-only text,
or when the word is no longer where its hat was drawn (`runHatAction`).
The writes go through the message box's own edit (`editAnyBox`), so undo and the field's draft see them as typing.
Copy uses the clipboard helper and says so in the status line when the write is refused.
A hat with no match, or an action that cannot run, says so in the status line and keeps nothing selected.
Take and point both select the word, so they read alike.

## Cards and panels

A card's or panel's frame is another page, so its bridge (`src/shared/plugins/frameHatsScript.ts`, spliced into `FRAME_BRIDGE_SCRIPT`) reads its words for the window, as it does for finding.
The window sends `hats-read` with the part of the frame the person sees, and the bridge answers `hats-lines` with its lines (the same grouping as the window's) and the values of its text boxes, at most `FRAME_HATS_LINES_MAX` lines of `FRAME_HATS_LINE_MAX` characters.
The window allocates hats over the frame's lines and the window's own as one view, asks `hats-place` for where each hat's character sits, and draws the hat over the frame.
Each frame's lines outside its blocks of code are one text editor of their own (`editorsOf`,
`frame:<n>`,
stable while the frame stays):
lines run down the window whatever column they are in,
so in one document with the window's lines a range over several of a page's lines would read,
copy and flash the words the window draws beside them.
Its lines come in the page's own order,
the order its bridge read them in and the one a take selects in,
never down the window:
a maximized card draws its body in two columns (`docs/renderer.md`,
"Two columns on maximized cards"),
so down the window its second column's lines would fall between its first's.
Its words still rank by distance down the window beside the window's own,
through `sharedRanking`,
and words as far from the cursor rank in reading order,
so a card's word ranks where it would in one editor with the window's words.
A range from the window's words to a page's words is refused in the engine's own words, since it runs between two editors.
The window draws every hat, never the page, so one allocation, one set of colors and one legend serve the window and its frames; it draws only the points the page answers that fall inside the part of the frame that shows.
`hats-lines` also says where the page's cursor is, as a line and a place in it: the caret of its text box while the page holds focus, the card cursor's character while it is drawn, the caret of the text box it focused last, or the end its selection was made toward; none while a secret box holds focus.
A caret put in a box leaves the card cursor drawn, so the box's caret wins only while the page holds focus.
Each read arms one `hats-moved` in the page: the first scroll, change, typed character, loaded picture, ended animation or moved cursor or focus after it says so, a moment later and with no time limit, and the window's next read arms it again, so the window reads again and its hats follow; a page born after a read (a card body rebuilt, a panel that finishes loading) says so when it is ready, and the hats of a card that closes go with it.
A line is in view as a whole when its paragraph, bullet or row shows, so a link or bold word scrolled out of view keeps its characters in the line and the hats after it stay put; words in a closed `<details>` other than its summary wear no hat.
A hat action goes back as `hats-act` after the window gives the frame its focus, since a page may click or edit only while its frame holds focus: `take` selects the word in the frame, `follow` clicks its link or button, `edit` chucks, changes or inserts in a text box of the card, leaving the caret there, `caret` puts a text box's caret between two characters, and `scroll` puts the word at the `block` it names (the top, middle or bottom) of each of the page's own scrollers, less a reading margin, and takes no focus; the window then measures where the word is and moves its own scrollers the same way, since a page never scrolls the window.
A `hats-place` entry that names an end also answers the rectangles of those characters, in the newest read or in a kept one while its words still read as they did (see below): a scroll's window move uses them at once, and Talon's flash and highlight draw over them until the page reads again; for a word in a text box, they count how far the box is scrolled when the page measures them.
In a text box, the window's or a card's, the rectangles are cut to the part that shows, so characters the box has scrolled out of sight draw nothing.
Bring from a text box of a card sends `insert`, which writes the word into the box the page holds focus in, never a secret one.
A word is acted on only while the page still reads it as it did at the read, so a card that rewrites its text in between gets `moved`.
The window shows its own hats first and the pages' when they answer, keeping the pages' last hats drawn and allocated meanwhile, so a card's hat neither blinks nor changes letter and a page that never answers costs only its own hats.
Escape leaves hat mode at once, even while a page has not answered.
The bridge answers `hats-acted` with `done`, `moved` (the page changed since the read), `none` (nothing to follow) or `locked` (read-only text, a read-only or disabled box, or a word outside a text box), and the window says so in words.
`hats-read` also carries the line height Line height for hats sets, or none, and `hats-space` carries only that, with no sequence number and no answer: the bridge keeps the rule in a constructed style sheet adopted by the document, so it adds no node the page or its own watch sees, and a change of it arms nothing new but says `hats-moved` once a read armed it, since the page's height changes with it.
Every message carries the document id, each but `hats-space` a sequence number, and the window takes an answer only for the sequence it asked.
The page keeps each read for 30 seconds after a newer read replaced it, the span the window keeps a phrase's placement beside newer ones, so a spoken phrase that names hats drawn when it began still acts on that read's words while each still reads as it did, and refuses once it changed.
A secret field is never read or edited, and wears a hat for take only, and a card's page cannot learn more than it already shows.
`docs/live-prototype-security.md`, "Hats in a card" holds the permissions.

## The status line

The status line, a strip at the top of the window, says what hat mode is waiting for and the words of a refusal: a key that names no hat, a word that moved, an action that cannot run.
A spoken command that Talon sends and the window refuses shows the same words it answers Talon with, for four seconds, whether hats show or are hidden, so a refusal is seen where the words were spoken.
Hover says the label of the control or word under the hat there too (`docs/talon-door.md`, "Cursorless's actions as Infinitary's").

## Code scopes

A block of code is a file in its language, so Cursorless's language scopes ("function", "class", "key" and the others whose queries read one syntax tree) work on it as in VS Code.
The file holds only the lines in view, as everything in view is what wears a hat, so a function partly scrolled out is taken and copied in part.
The window and a card's bridge name a block by its `pre`: the language comes from a `language-ts` or `lang-py` class or a `data-language` on the `pre` or its `code`, read by `codeLanguageOf` (`src/shared/codeLanguages.ts`, which also lists the 13 language ids and the grammar each uses: TypeScript, TSX, JavaScript, JSX, Python, JSON, JSON with comments, CSS, HTML, shell, YAML, Go and Rust).
The card-authoring text asks an agent to write each block as `<pre><code class="language-ts">` (`src/core/prompts/cardContract.ts`), so a block on a real card is meant to name its language.
A `pre` in the window that names no such language is a plain-text file of its own,
where only the scopes that read text alone work,
pairs and items among them,
so a range or pair over its lines reads,
copies and flashes only them,
never the words another column draws between them;
a range from the prose around it into it is refused in the engine's own words,
as for a named block.
A card's page reads only blocks that name a language, so in a card such a block stays plain text in the page's editor, whose lines are the card's alone.
In a card such a block's lines are selected together only on the card cursor ("Cursorless on the card cursor"): with that switch off, and on a panel's page or a past card, a pair over several of them, such as "curly" on a function's body, is refused in words, since the page's own selection runs over several lines only in a block that names its language.
`editorsOf` (`hatAllocator.ts`) makes each block an editor of its own (`windowEditor.ts`,
`code:<n>`,
stable while the page changes),
so a named block's lines are the file the grammar parses,
and its words rank beside the page's by distance down the window's text from the cursor,
through `sharedRanking`;
a cursor in a block,
in a card's page too,
ranks from there.
"This" names the words a person selected in whichever of the window's editors they lie, so a selection in prose stays "this" while a block is the editor nearest the cursor.
A crewmate's Edit diff is a block too, when its path names a language: its added and unchanged rows are the file, and its removed rows stay plain text outside it.
A card page's blocks arrive as the `code` pair (block id, language) on each `hats-lines` line (`frameHatsScript.ts`); a line's blank neighbours are not read, so the parsed file has no blank lines.
While a block is in view, `loadCodeLanguages` (`commandServer/engineHost.ts`) reads the grammar and Cursorless's own queries for each language in view and for each language a hat the command names sits in (a card's code that the window's own scan does not read), and only then does the engine ask for a scope.
The grammars are `@cursorless/tree-sitter-wasms`' files and the parser is web-tree-sitter's, both bundled by the build (`commandServer/windowTreeSitter.ts`) and read from the app, never fetched from outside; the window's policy already allows WebAssembly (`wasm-unsafe-eval`, `docs/architecture.md`, section 4), so the policy is unchanged.
The queries are Cursorless's, copied for those ids at the pinned commit into `src/renderer/src/cursorless/queries/` (`README.md` there), and each loads when its language is first met.
The grammars, parser wasm and queries are built into the renderer's assets and are the app's only addition; the package that holds the grammars is a build-time input, so the packaged app carries no second copy.
A take that runs over several lines of a card's block selects them as one, inside that block only: `hats-act` carries the later line (`lineEnd`, `endTo`, `endWord`), and the page refuses it, in words, when either end moved or the two lines are not both in one block or both in none.
While Cursorless uses the card cursor is on, a take over several lines of a block in the shown card's body is one visual selection instead, as any other take on those words is; this block take applies while the switch is off, and on a panel's page or a past card.
Code is read-only, so scopes select, copy and flash there and the edits stay refused in words.
Pairs ("round",
"curly",
"quad" and the rest) and the comma-separated item need no grammar:
Cursorless finds them by searching a document's whole text,
so they work on the page's words,
a card's words,
a block of code and a text box alike,
and over several lines of a card where any other take can;
a card's search reads only the card's page,
so a bracket the window draws beside it never ends a pair.
That search counts characters through `getText()`, so `WindowDocument` (`windowDocument.ts`) gives and takes offsets in that same text.
Cursorless keeps the last pairs and items it found by a document's address and version, and the window makes new documents for each command, so the Talon door clears what it kept before each one (`commandServer/runRequest.ts`).
Lines run down the window whatever column they are in, so a range over several of the window's own lines leaves out the lines another column draws between its two ends, a card's page included, and holds every line of a block of code between them, though the block is an editor of its own (`takenSpan` in `windowEditor.ts`).
Its copy,
bring,
get text,
flash and highlight hold those same words,
less any piece the page lets no selection hold (`user-select: none`,
such as a thread line's time;
`windowTake.ts`):
the copied engine's copy,
bring and get text read them from the range's editor (`takenText`) in place of the document's text,
whose offsets must stay as the engine counts them (`README.md` in `src/renderer/src/cursorless/`).
A held highlight keeps the words its first measure read, so it stays on them when one of its lines changes.
A range or pair over several lines of a card's page,
or inside one block,
reads,
copies and flashes only that page's or block's lines (`WindowEditor.rectsOf`,
`cardBoxesOf`),
since each is a document of its own.
A card's page is read in its own order,
so over several lines of one column of a card drawn in two columns they hold the lines a take selects and none of the other column's.

## Cursorless on the card cursor

Cursorless uses the card cursor, on by default and greyed while Cursorless is off, is part of the look (`cursorlessCardCursor`, the `cursorless-card-cursor` row, written only while off, and the first mate's `cursorless-card-cursor` line), like Line height for hats.
While it is on, a take or point on read-only words of the shown card's body, a multi-line take over them, and a pre or post there, go through `hats-act` with the acts `visual` and `cursor` (`src/renderer/src/hats/cardTake.ts`, `hatsMark` in `frameHatsScript.ts`) instead of `take`: the window makes its own cursor request first (`armCardTake` in `cardVisual.ts`), and the page checks the words against its read, as for any act, and draws the card's own visual selection or cursor, posting no words.
The act reaches only the body of the shown card, never a text box, a panel's page or a past card, and only a take, pre or post (`SetSelection`) or a hat-mode take reaches it; a selection another command sets first, such as a copy's, keeps the page selection.
`docs/keyboard.md`, "Cursorless on the card cursor" holds what the keys do, and `docs/live-prototype-security.md`, "Cursorless on the card cursor" the permissions.

## Hat colors

The hats' colours are the `--hat-*` tokens of `src/renderer/src/design/tokens/colors.css`, one for grey and one for each of VS Code's nine colours, in the dark and the light theme.

## The cheatsheet

Cursorless's own help page lists what its spoken commands do; the Cursorless cheatsheet page lists what they do in this window, as a full page in the browser, as Cursorless shows its own.
Open Cursorless cheatsheet (`hats.cheatsheet`,
⌃⌥/ on a Mac;
cheatsheet,
cheat,
sheet,
cursorless,
reference,
help,
spoken,
page and browser find it) and Talon's "cursorless cheat sheet" (`docs/talon-door.md`) hand the browser the address saved as the Cheatsheet page of Settings → Keyboard → Cursorless.
Neither needs the hats, so both open the page with the Cursorless switch off too; in a browser's page the address opens in a new tab of that browser.
With no address saved,
command search shows on the command's row where to save one and Talon's request answers with the same words,
while ⌃⌥/ does nothing,
as the key of any command refused now does;
the window's open gate (`inf:app:open-external`) still decides which addresses reach the browser,
so a plain http address opens on this computer or on one of the person's computers by its short name.
The window draws no cheatsheet of its own.

The Cheatsheet page is a saved row of its own,
`settings.cursorlessCheatsheetPage` (`src/shared/cursorlessCheatsheet.ts`):
an http or https address,
or nothing,
read and written through `inf:settings:cursorless-cheatsheet-page:get` and `:set`,
pushed whole on `inf:settings:cursorless-cheatsheet-page`,
and empty until saved,
since the page's address is one of the person's own computers.
It is never a key of `settings.hats`, which is strict: a build that did not know the key would read the row as unreadable and reset the hat colors and shapes.
The first mate reaches it through the `cursorless-cheatsheet` line of the action catalog, with the value `{ address }`; a panel cannot read or change it.
A window that views another computer's first mate asks the first mate for it, and says to update there when the first mate does not list `cursorless-cheatsheet-page`.
The Cheatsheet panel switch the window's Cursorless panel had, `settings.cursorlessCheatsheet`, is still answered on its requests for an older window, and nothing in this build reads it.

### The page

`scripts/fork_cursorless-cheatsheet/` serves the page over HTTP from one of the person's computers (its `README.md`):

- `page.ts` writes `index.html`:
  Cursorless's own page,
  `template.html` from the Cursorless VS Code extension (MIT),
  with its `cheatsheet-data` script holding the window's sections (`cheatsheetPageHtml`,
  `src/renderer/src/hats/fork_cheatsheetPage.ts`).
- `refresh.sh` copies `~/.cursorless/state.json` from the computer Talon runs on over ssh,
  keeps the last copy when that computer does not answer,
  and runs `page.ts`;
  `serve.sh` serves the folder on port 8799 of the computer's Tailscale IPv4 address alone.
- `install.sh` runs both under launchd as `com.trillium.cursorless-cheatsheet` and `com.trillium.cursorless-cheatsheet.refresh`,
  the second at load and every hour,
  from the checkout it is in,
  which is a lasting clone of its own at the build the computers run.

The page's sections are Cursorless's Actions,
then Actions while typing in a text box,
Destinations,
Scopes,
Modifiers,
Paired delimiters,
Special marks,
Compound targets (the ranges Cursorless names,
such as between and past),
the Colors and Shapes Infinitary turns on by default,
Hat mode keys,
and Refused in Infinitary's window;
a section with no rows is left out.
Refused in Infinitary's window names each action the window refuses by name in the person's own word for it, such as snippet make for snip make, with why it is refused.

The page's rows come from one place:

- `src/renderer/src/cursorless/lib-common/cheatsheet/` is Cursorless's `getCheatsheetInfo` at the pinned commit, with the spoken forms and meanings Cursorless itself shows.
- `src/renderer/src/hats/cursorlessSupport.ts` holds one typed support table over every Cursorless action id:
  it works on any word,
  works on the card or task a hat sits in (Annotate,
  a window command;
  it says in words when the hat sits in no card),
  works where text can be edited (in the window,
  every text box but a secret one under the default `every-box` and a message box under `message-boxes`;
  in a card's text box chuck,
  change,
  bring,
  swap and move under either answer,
  and never a snippet),
  or is not here,
  with its reason.
  The Talon door refuses a not-here action by that reason before reading any text, and `WindowEditor` reads the same table for the refusals of the actions the engine reaches it through (indent, dedent, break point, rename, extract and git).
  Both name the action by the person's own Talon word when `~/.cursorless/state.json` on the window's computer renames it,
  such as "Push has no meaning on Infinitary's window" for a file that says push for indent,
  in the words Talon prints and the status line shows.
  They read the file through `inf:cursorless:spoken-forms` again for each action they refuse (`ownRefusalOf`,
  `src/renderer/src/hats/fork_ownRefusal.ts`),
  so a word Talon reloads names the next refusal;
  with no file,
  an unreadable one or no words for the action,
  the refusal keeps Cursorless's word.
  Scout all finds the words in the Tasks panel; snip make is refused with Infinitary's own words.
  The same file lists the scopes, modifiers, paired delimiters and marks that work.
- `buildCheatsheetData` (`src/renderer/src/hats/cheatsheetBuild.ts`) keeps Cursorless's rows to those,
  and lays the person's own Talon words over Cursorless's:
  a type the file does not carry keeps Cursorless's rows,
  a form the file turns off drops its row,
  and a hat color or shape the file renames shows its own word.

Vertical ranges, a compound target that needs a cursor on each of several targets, are left off, and a code scope such as a function is left off too, since it finds text only on a block of code ("Code scopes").

### The person's own Talon words in a panel

A panel may read the same data in the person's own words:
the `cursorless.cheatsheet` read (`src/shared/reads.ts`) carries `inf:cursorless:spoken-forms`,
a host channel,
so the window's own shell answers it (`src/main/cursorless/spokenForms.ts`) and never the first mate,
and again every five seconds.
`~/.cursorless/state.json`,
which cursorless-talon writes beside Talon,
is read on the computer whose window shows the panel,
which is the computer Talon presses keys on,
and the window turns the answer into the page's data (`presentCheatsheet`,
`src/renderer/src/hats/cheatsheetWords.ts`).
A file that is missing or cannot be read is said as such, and the panel keeps Cursorless's own words.
A paired browser's page can read no file on its computer, so there the read says the file cannot be read (`forkAnswers`,
`src/web/fork_standIns.ts`),
and never answers with the first mate's computer's words.

## On the iPhone

The iPhone and iPad app draws hats over the words in frame and has hat mode from a hardware keyboard (`ios/Infinitary/InfinitaryApp/PhoneHats.swift`).
It follows the computer's row: the phone reads `settings.hats` over the view's `inf:settings:hats:get` and the push, so the Settings switch on the phone and the computer's are one, and a computer that does not list `hats-settings`, like the sample, draws no hats on the phone.
Settings → Keyboard on the phone holds the rows of the computer's `settings.hats` row: the Cursorless switch, Show hats at start, the hat colours and shapes, and the hat size and height, built from it by `keyboardPage` in `src/renderer/src/settings/phonePages.ts` and saved through `inf:settings:hats:set`; against a computer that does not list `hats-settings` the page says to update there.
Line height for hats and the Cheatsheet page stay off the phone's Keyboard page:
the phone draws its hats over its words as they are spaced (`phoneCard.hat` reads a card's page with its own spacing),
and Talon and ⌃⌥/ open the cheatsheet page from a computer.

iOS hands an app neither the words its labels draw nor where their letters sit, so the phone reads its own screen.
`PhoneHatsScanner` takes a picture of the app's window, which leaves the hats' own window out, and reads its words on the device with Vision, with nothing sent anywhere; a letter sits where Vision's letter boxes put it when the word's box holds one for each of its characters, and is otherwise worked out from the system font's widths.
Reading takes some icons for characters, such as the Tasks tab's list for "0-", a chevron for "<" or the gear for "503", so a word read over a symbol or template picture UIKit draws, as the tab strip draws its tabs' marks, or over an icon marked with `.phoneHatIcon()` (`PhoneHatIcons`), as the top bar's gear is, gets no hat whatever reading made of it.
Another icon SwiftUI draws is no picture the scanner can find, and the letter boxes find nothing in it, so a word with no letter and no letter box in it gets no hat either; any other word with a letter keeps its hat, since the letter boxes miss some words, such as white words on a coloured button.
A line's hats sit over its tallest letter, so a hat clears a word's one capital, as in "Done".
The lines go to the desktop's own code run in JavaScriptCore:
`ios/Infinitary/HatsRuntime/hatsEngine.ts`,
bundled with the vendored engine's allocator over the window's own document (`src/renderer/src/hats/windowDocument.ts`),
the row's schema,
hat mode's step and its words by `node scripts/generate-phone-hats.ts` into `HatsEngine.generated.js`,
which every build writes with the phone's other generated files (`scripts/phone-files.ts`),
never committed.
A text box the picture shows words in gives its own words in place of the read ones (`PhoneHatsBoxes.lines`): the box holds its text and where each letter sits, which a reading can run together, and a box the picture shows no words in, being covered or scrolled away, gives none.
A line's slot belongs to its text, since the phone reads no node, so words read again after a scroll keep their hats, which move with the slot to where the line sits now, as the window's do (`movedWithLines`); a line read a little differently, as under a bar's blur, hands its hats to the same words on the new line that shares more than half its words (`carried`).
Words drawn inside an empty text box are its placeholder,
which the box does not hold,
so they get no hat;
the desktop's empty-box hat is a hat on the box itself,
which the phone does not draw,
and the phone follows none of the three empty-box settings.
A secret box, a password, one-time code or card-number box, gives no words, so no hat sits over its text and no action reads or writes it.
The phone's refusal words for chuck, change and bring (`hatsNotEditable`, `hatsNoTextBox`) name the message boxes, since the phone writes only there;
the desktop's own words for every text box are `hatsNotEditableBox` and `hatsNoEditableBox`.

The hats are drawn in a window of their own over the app (`PhoneHatsLayer.swift`) that never takes a touch or a key, in the desktop's shapes and its `--hat-*` colours (`PhoneHatColors.generated.swift`); the window wears the app window's light or dark and its colour theme, dressed again at each placing.
They are allocated again over what is in frame whenever the frame changes (`PhoneHatsWatch`): a finger lifting once every scroller has come to rest, the keyboard showing or hiding, a text box's text changing, the app coming back, and a look every 1.5 seconds, while no scroller moves, at a small picture of the window that catches a new card, tab, sheet or a list that changed on its own.
While a finger is down the hats are taken away, so none is left over a word that moved, and a reading whose frame moved while it was read, such as a list still gliding, is dropped with the hats it would replace.

Hat mode starts from ⌃⌘H and Show or hide hats is ⌃⌥H, as on a Mac; both are key commands on the scene (`PhoneHatsKeys.swift`), and hat mode's keys are registered only while it is on, ahead of the text box under them.
The keys, the status line and its legend are the desktop's (`hatModeStep`, `hatLegend`).
Hat mode keeps the hats it starts over while the frame stays still; started while none is placed, as just after the frame moved, or when the frame moves under it, as when a hardware key hides the on-screen keyboard, it waits for the next reading and holds the keys typed meanwhile, as the desktop holds them for a fresh read.
The keyboard's will-change notice takes the hats away before the frame moves and drops a reading already under way, so a key typed as the on-screen keyboard goes waits for the hats placed over the moved frame instead of acting where its word was.
Take, point and copy select the word when it is in a text field and otherwise light its box for a moment, saying the text cannot be selected (`hatsPhoneOnlyLit`); copy writes the clipboard.
Over a card body's own words, take selects the word in the card's page through the page's hats bridge (`phoneCard.hat` in `ios/Infinitary/CardRuntime/cardHost.ts`), which finds the word the phone read where its hat sits, and the body then holds focus, so ⌘C copies it.
Chuck, change and bring write only in a message box marked with `.phoneHatMessageBox()`: the composer, a card's reply and a task's steer box.
Follow presses a control marked with `.phoneHatFollows(when:)`, which a card's choices and its Done carry, and each segment of the tab strip and the sidebar's picker (`.phoneHatFollowsSegments`) whose name shows, as the iPad's sidebar shows its tabs' names; the iPhone's tab strip draws icons, which wear no hat, so ⌘1 to ⌘4 switch its tabs instead.
Over a card body's own words the page's bridge presses the link or button around the word, as a press would, and follow refuses in words where neither is under the hat.
Only the top screen's boxes and buttons are under a hat (`PhoneHatsBoxes.topScreen`): a sheet such as Settings leaves the screen under it in the window, so its message box and its controls take no action while the sheet is over them.
Without a hardware keyboard hats still show, and nothing on screen starts hat mode.

## Tests

`src/shared/hats.test.ts` holds the model and the key resolution.
`src/renderer/src/hats/hatAllocator.test.ts` runs the adapter's own editor over the engine with stand-in lines:
the grey hat,
first-letter avoidance,
plain before shaped,
a hat staying on its word as the view scrolls or the text above it changes under balanced stability,
the grey hat moving with the cursor under greedy,
a word that a layer covered getting its hat back when the layer closes,
and a card's word keeping its hat when the window's words come back first,
which letters stay bare,
and the word separators splitting or joining an identifier.
`src/renderer/src/commandServer/webTreeSitter.test.ts` runs Cursorless's own queries over each bundled grammar and finds a scope in a sample of each language.
`tests/browser/cursorless-door-pairs.test.ts` takes pairs and items on the page's words, a card's words, code and a message box, and again after the text changed since the last command, and over several lines with other words beside them, and `tests/e2e/cursorless-pair-scopes.spec.ts` does so in the built app.
`tests/browser/cursorless-door-copy.test.ts` copies a range over several of the window's lines with another column,
a card page's lines,
a fenced block that names its language or none and an Edit diff between its ends,
and over thread lines with their times,
and holds the words on the clipboard and the flash's boxes;
it also holds a highlight on its words after a line changes,
copy funk inside one block,
a bring into a message box of a range with another column or a fenced block between its ends,
alone and joined with another word,
get text of such a range,
and the fallback a bring of one answers while a field the engine does not edit holds focus.
`tests/browser/fork_cursorless-door-card-copy.test.ts` copies a range over three lines of a card's page,
a pair over a card's code that names no language and a pair over the window's block that names none,
each with other words drawn between its lines,
and holds what reaches the clipboard and where the flash is drawn;
it refuses a range from the window's words to a card's,
and copies "this" from selected prose beside the nearest block;
`tests/e2e/cursorless-pair-scopes.spec.ts` copies over a card's lines with the thread beside them in the built app.
`tests/browser/fork_cursorless-two-column-copy.test.tsx` maximizes a card in the real window until its body stands in two columns,
copies and takes a range and a pair down the first,
and holds that both give the same words and that each flash box lies on that column.
`tests/browser/cursorless-door-code.test.ts` runs "take funk" and "take key" on code in a real layout, and `tests/e2e/cursorless-code-scopes.spec.ts` runs it in a card of the packaged window under its own policy.
Both journeys ask Talon's recompute (`hatsDrawnAgain` in `tests/e2e/talonRequest.ts`) before they read a hat after a take, a key or typed words, and after a card is shown once its page's words wear hats, as a person reads the hats drawn after the move.
`src/core/storage/settingsStore.test.ts` holds the separators row's default, a row it cannot read, and that saving it leaves the hats row alone; `src/shared/hatsActions.test.ts` holds the first mate's `cursorless-engine` line.
`src/renderer/src/hats/hatsState.test.ts` holds the switch, the toggle and the key recording.
`src/renderer/src/hats/hatActions.test.ts` holds which fields chuck, change and bring may write, and copy's write and its notice.
`tests/browser/hats-line-height.test.tsx` draws the real window with a card whose title wraps: each hat over its second line sits below the letters of the first while the setting is on, a four-line draft written while it is off shows every line once it turns on, with a hat on each, grows again with a bigger hat and keeps a hat on each line as it turns off, and the command, hidden hats, Cursorless off and the Settings switch by keys each give the title its own spacing back.
`tests/browser/hats-line-height-draft.test.tsx` draws the overlay and a draft box at the foot of a column with no card's or panel's page, whose answer would read the window again: as the spacing turns on, grows with a bigger hat and turns off, the hats the round draws are where a fresh read puts them, one on each line of the draft.
`tests/browser/hats-line-height-cards.test.tsx` draws the real window with a card whose body wraps over four lines: as a fresh read of the page draws them, the hats over its later lines sit below the letters of the line above, with a bigger hat too, and the command, hidden hats and Cursorless off give the page its own spacing back; a drawing in the body keeps the page's own line height throughout.
`src/core/core.settingsParity.forkSwitches.test.ts` reads Line height for hats on in a fresh home and turns it off and on through the first mate's `app_change`, as its Settings switch does, and reads Hat stability greedy there and sets it to balanced and back, keeping the rest of the hats row.
`tests/browser/hats-settings.test.tsx` draws the real window: a card's title wears a hat on every word, and Settings, Appearance puts hats on its tabs and theme tiles and none on a row's title or description.
`tests/browser/hats-bare-words.test.tsx` draws the real window with a five-choice card: the four choices ⌘1 to ⌘4 press wear no hat and each key still presses its own choice, the fifth choice, Chat, Explain more and the title keep theirs, the fifth choice pressed while the core holds its answer reads Working… with no hat, and a live call's chip over the maximized card says Working with no hat.
`tests/browser/hats-working-bare.test.tsx` holds that the first mate's Working line wears no hat above the message box or in the conversation, while the captain's message beside it keeps its hats.
`tests/browser/hats-scan.test.ts` (which also scans an empty box's hint,
centered by `::placeholder` too,
name,
tag and a secret box that is never read) scans a real layout:
a bullet with bold words and a link,
a table row,
a button and a preformatted block as lines,
clipped and scrolled text,
a covered message box and the measuring a busy window needs,
counted,
never timed.
`tests/browser/frame-hats.test.ts` runs the real bridge in a sandboxed frame:
line grouping,
secret fields,
take,
follow,
chuck and its refusals,
crown,
center and bottom in a list of the page,
the cursor a read reports,
placement,
in a one-line box scrolled sideways too,
a card's empty boxes named by hint or name,
a centered hint measured where it is drawn,
and none read while the empty-box switch is off,
a secret box never read and take putting the caret in a box,
and the rectangles of a text box's words however far the box is scrolled.
`tests/browser/cursorless-door-cards.test.ts` also holds the ranking from a focused card's cursor,
in its prose and in a block of its code,
the editor a command runs in from each,
and a text box's caret.
`tests/browser/hats-focused-box.test.ts` holds that a focused text box ranks first,
from a caret at the end of its text,
though a button's corner is nearer its middle than its own lines,
so its words keep their hats when more of the window's words join,
and that a focused empty box does not outrank a draft nearer the cursor.
`tests/browser/fork_hats-own-mutation.test.ts` holds which changes to the page are the hats' own,
a scan's measuring copies and the overlay's drawing,
which wake no new read,
and that an attribute change on the body is not.
`tests/browser/fork_hats-long-word.test.ts` holds that a pasted address is measured a few times however long it is,
and that the part found to show is the one a reading of each character finds.
`tests/browser/hats-sideways-box.test.ts` scrolls a one-line box of the window sideways, read from the left and from the right, and holds each hat, flash and highlight against the character Chromium itself puts a caret at.
`tests/browser/hats-stability-setting.test.tsx` holds the Hat stability row: Greedy by default, and a pick saved to the hats row.
`tests/browser/fork_hats-take-from-search.test.tsx` draws the real window with a card and a message typed in the message box,
and starts hat mode from command search's row:
once the hats freeze,
none sits on the closed search's words and every word of the window and the card wears the hat it wore before the search opened,
with a message typed in the message box and with it empty.
`src/renderer/src/hats/fork_hatAllocator.emptyBox.test.ts` holds that an empty message box's hint,
covered by a layer for a moment,
gets back the hat it wore rather than the one a fresh allocation would give.
`tests/browser/fork_hats-empty-box-settings.test.tsx` holds the Hats on empty boxes switch,
Box with no hint and Where a hat may write rows:
their defaults,
each pick saved,
Box with no hint disabled while the switch is off,
and no empty box wearing a hat in the window with the switch off.
`tests/browser/hats-overlay-pages.test.tsx` runs the overlay over a stand-in page:
a refused command's words show in the status line with hats showing and hidden,
a page that never answers costs only its own hats,
a card's hat keeps its letter across a rescan,
a closed card's hats go,
hat mode holds its keys until the fresh read lands and marks its hats frozen only then,
a new hat mode starts without the mark,
Escape leaves at once,
and Talon's recompute answers only once the read it started has landed.
`tests/browser/hat-frames-places.test.ts` holds that a point a page answers outside the part of the frame that shows draws no hat.
`tests/browser/fork_hats-follow-scroll.test.tsx` keeps every scroll event from the overlay and scrolls a column,
a fold inside it,
a pane laid out from its end,
a pane that scrolls sideways,
a text box and a transcript longer than one animation covers:
each hat still sits over its word.
It also runs the overlay,
in a browser with scroll timelines and in one without,
over a scrolling column with a header that sticks,
a stand-in card's frame,
a text box and a fold that scrolls its own text,
with the rounds held:
after a scroll each hat sits over its word as before it,
a hat whose word left the column,
the box or the fold hides,
the header keeps its hat,
the next scan draws each kept hat where it already was,
the name in an empty box goes with its box and hides with it,
and in hat mode the line covers the hats under it,
a moved hat's keys still take its word and the hat of a row a long list stopped drawing hides.
`src/renderer/src/hats/hatActions.frame.test.ts` holds a card's words acted on through the frame (focus first, edit, bring into a card's box).
`src/renderer/src/plugins/frames/frameHatsAsk.test.ts` holds the window's questions to a page: numbering, a late or silent answer, and a frame that goes.
`tests/browser/card-hats-note-box.test.tsx` chucks a word in Annotate's note box.
`tests/browser/cursorless-engine-settings.test.tsx` draws the real window: the Word separators row starts at VS Code's default and saves what is typed, and a saved `-` joins a hyphenated word in the message box under one hat; with hats hidden, a separator saved there changes the word "take token" selects.
`tests/e2e/cursorless-frame-hats.spec.ts` takes and chucks words by their hats inside a card, brings a word of the card and of the window into the card's text box, finds none over a password box, and, in a fill panel, shows hats over the first rows, moves them with a scroll inside the panel and takes a word there.
`tests/e2e/hats-view.spec.ts` joins a second app to a first mate as its window.
Its first case reads and saves the first mate's Cursorless row with nothing withheld,
and also expects the Cheatsheet and word separators rows to show no update-there words and the type-at-cursor switch to be drawn.
Its other cases each withhold one change and expect the window to answer that way:
`hats-settings` shows the update-there words on the Cursorless row and draws no hats;
`cursorless-cheatsheet-page` shows them on the Cheatsheet row;
`cursorless-engine-settings` shows them on the word separators row;
`hats-type-at-cursor` rejects the type-at-cursor read with them and draws no switch;
`hats-stability` shows them on the Cursorless row once Balanced is picked in Hat stability.
`tests/browser/cursorless-card-cursor.test.tsx` draws the real window and plays SetSelection's calls over the page's real read: a take on "queue" then `e` selects "queue sent", a take with the cursor showing leaves one mark, pre and post put the cursor on the word's first character, the one after it and, at a block's end or before a line break, the last one, and a take over two lines is one selection.
`tests/browser/cursorless-card-annotate.test.tsx` holds, on the same real body, that comment over the card cursor keeps its words highlighted and that reference picks its word.
`tests/browser/cursorless-card-cursor-emacs.test.tsx` holds that Ctrl-F's move extends the same take, and `tests/browser/cursorless-card-cursor-off.test.tsx` that a take keeps the page selection and pre is refused while the switch is off.
`src/core/core.settingsParity.forkSwitches.test.ts` reads the switch on and turns it off and on through the first mate's line, as it does Line height for hats.
`tests/browser/cursorless-cheatsheet.test.ts` runs every action of the support table through the engine in a real page (a row marked any or box must run,
a row marked none must be refused in the table's words,
and a card row must say in its own words what it needs on a page with no card),
and the listed scopes,
modifiers,
paired delimiters and marks.
`tests/browser/fork_cursorless-refusal-words.test.ts` sends Talon's request for a refused action over the window's real API:
a file that renames it makes Talon's answer and the status line name it by that word,
through a custom command too,
and no file,
an unreadable file or no words for it keep Cursorless's word.
`src/renderer/src/hats/fork_cheatsheetPage.test.ts` builds the page from the vendored template:
its sections in order,
the refused actions in the person's own words (snippet make for snip make) and in Cursorless's without a file,
and every `<` of the data escaped;
`tests/fork_talon-cheatsheet.test.ts` runs `talon/infinitary_cursorless.py` against a stand-in Talon and expects its cheat sheet action to ask the window and open no file.
`tests/e2e/cursorless-cheatsheet.spec.ts` opens the saved page by ⌃⌥/ (a Mac's key),
by command search and by the door request with the Cursorless switch on and off,
finds no Cursorless panel on the rail,
and says where to save a page when none is saved.
A window started again reads the row once more when its first mate answers (`rereadHats`, held by `hatsState.test.ts` and, through the store's return to reach, `store.reconnect.test.ts`).
A journey's launch (`launchApp`) saves the hats row off in the launched folder before the app starts, unless the journey passes `hats: true` or already saved a row, so a journey that does not test hats keeps its pixels and hit tests and the board counts no task.
A folder seeded at another schema is left unopened and its row is turned off through the app; a journey that starts a first mate on a folder before launching a window on it saves the row first, and a window joined to another first mate leaves that first mate's row alone.
A browser test's home keeps hats on but saves Line height for hats off before its seed and boot (`tests/helpers/browserFreshHome.ts`), so a browser test that measures a layout measures the window's own spacing; the seeds of `tests/browser/hats-line-height.test.tsx` and `tests/browser/hats-line-height-cards.test.tsx` turn it on.

`tests/e2e/cursorless-hats.spec.ts` starts with Cursorless on, turns it off and on again in Settings, turns Line height for hats off by its switch's keys and on from command search, hides and shows hats from command search, and takes, copies, brings, follows and chucks words by their hats with real keys under the default Vim preset.
It also scrolls the message by a line and expects each hat to stay, and, on a Mac, starts hat mode with a card's frame focused and expects the frame to hear no key.
`tests/phone-hats-engine.test.ts` runs the bundled phone script as the phone does: a word keeping its hat as its line moves in frame and when its line is read a little differently, only words in frame wearing one, each hat over a character of its own word, hat mode's take, chuck and Escape, and a row that cannot be read reading as the defaults.
The hats part of the phone check (`PhoneJourney+Hats.swift`, `tests/helpers/phoneHats.ts`) starts with the row on and expects no hat over the top bar's or the pager's icons, scrolls Tasks and expects the hats to follow what is in frame and, in the dark appearance too, no hat over the top bar's icons, switches tabs and expects hats over the shown tab's words alone, turns Cursorless off and on in the phone's Settings, chucks, changes and takes words in the message box by their hats, leaves hat mode on Escape, brings and copies a card's words, takes a word of a card's page and follows its button, follows a card's choice, finds no hat over a secret box, hides the hats, finds no hat over the message box's word under Settings, and joins as a computer that does not list `hats-settings`.
Every other phone part launches with the row off.
It also picks Balanced hat stability, scrolls the message by a line and expects each hat to stay, and, on a Mac, starts hat mode with a card's frame focused and expects the frame to hear no key.
