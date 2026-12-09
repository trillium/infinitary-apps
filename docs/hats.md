# Cursorless hats

Settings → Keyboard has a Cursorless group.
Its switch is off by default: while it is off no word is measured, no hat is drawn and no key answers, so the window behaves as it did before.
Turned on, a colored hat sits over one letter of each word the window shows, and a person names a word by its hat, as in Cursorless for VS Code.
The group copies VS Code's Cursorless settings (cursorless-dev/cursorless at 3c77c47, `packages/app-vscode/package.json`).

## The setting

`src/shared/hats.ts` owns the model and the saved row (`hatsSettingsSchema`).
The row is `settings.hats`, read and written through `inf:settings:hats:get` and `inf:settings:hats:set`, and pushed whole on `inf:settings:hats` after every write, so every window agrees.
A row an older or newer build wrote that this build cannot read is the defaults, switched off.

| Row | VS Code's setting | Default |
| --- | --- | --- |
| Cursorless switch | none: Infinitary's own | off |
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
It has a key and a command search entry, and it refuses in words while the switch is off.
`window run` runs it, since it only changes how the window looks.

## What wears a hat

`src/renderer/src/hats/hatTargets.ts` reads the window's own document: each word of every visible text node, and each word of a text box's value, which a hidden mirror lays out as the box does.
Text in a card's or panel's frame is another page, so it wears no hat yet.
A word is a run of letters, digits and underscores, or one mark of punctuation (`hatTokens`).
A scan keeps at most `HAT_SCAN_LIMIT` words inside the window and runs again, a moment after the page changes, scrolls or resizes.

## Allocation

A hat is a style over one character of a word, as in Cursorless, where "blue air" is the blue hat over an "a".
A style is a color, plus a shape when one is on, and costs one point for each (`enabledHatStyles`).
`allocateHats` walks the words from the one nearest the focused control, or the middle of the window, and gives each the cheapest free style over one of its first characters; a style over a character is used once.
Cursorless's engine is not published as a package, so Infinitary allocates by this module's rule rather than bundling the engine; `allocateHats` is the one place a later change would put the engine behind.
The allocation is frozen while hat mode is on, so a hat does not move under the keys.

## Hat mode

`hats.take` starts it.
It reads the keys in the window's capture phase, so nothing reaches the field under it.

1. Type the color's letter (`HAT_COLOR_KEYS`), then, for a shaped hat, the shape's letter with ⇧ (`HAT_SHAPE_KEYS`), then the character the hat sits over.
2. Before them, hold ⌃ with an action's letter to change what the hat does (`HAT_ACTION_KEYS`): the default takes the word, ⌃C copies it, ⌃B brings it into the text box that had focus, ⌃P selects it, ⌃O follows it by clicking its link or button, ⌃X chucks it and ⌃G changes it.
3. Backspace takes back a key and Escape leaves.

Chuck and change write, so they work only in the main message and a card's reply, the window's text boxes, and refuse in words on read-only text (`runHatAction`).
The writes go through the browser's own editing, so undo and the field's draft see them as typing.
A hat with no match, or an action that cannot run, says so in the status line and keeps nothing selected.

## Not built yet

Hats on words in a card's or panel's frame, Cursorless's spoken actions through a Talon command server, and hats on code scopes are separate parts of the plan this one starts.

## Tests

`src/shared/hats.test.ts` holds the model, the allocation and the key resolution.
`src/renderer/src/hats/hatsState.test.ts` holds the switch, the toggle and hat mode's entry.
`tests/e2e/cursorless-hats.spec.ts` turns Cursorless on in Settings, hides and shows hats by key, and takes and chucks a word of the main message by its hat.
