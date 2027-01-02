# Hats commands turn Cursorless on

Whether Show or hide hats and Turn line height for hats on or off turn Cursorless on while it is off (`docs/hats.md`,
"Hats commands turn Cursorless on") is the field `hatsCommandsTurnOn` of the `cursorlessEngine` settings row,
which holds the word separators.
A row without it reads as on,
so a profile with nothing chosen needs no migration.
The row is not strict,
so an older build drops the field,
keeps the separators and refuses both commands while Cursorless is off.
A save without the field keeps the saved answer (`SettingsStore.setCursorlessEngine`),
so an older window's save of the separators never turns the switch back on;
an older build that runs on the same data and saves the separators does.
