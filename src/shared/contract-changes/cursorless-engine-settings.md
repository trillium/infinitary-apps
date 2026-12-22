Adds the requests `inf:settings:cursorless-engine:get` and `inf:settings:cursorless-engine:set`, which read and write the Word separators and Hat stability rows of Settings, Keyboard, Cursorless, and the push `inf:settings:cursorless-engine`, which carries the whole row after every write.
The row is its own, beside the hats row, so a build that does not know it leaves the hat colors and shapes alone.
A view asks the requests of a home that lists this change and hears the push from it, so a window on another Mac reads and saves the same row.
A row that cannot be read is VS Code's defaults: `_` as the one word separator and balanced stability.
A side without the change has no such row, never sends the requests and ignores the push; a view says to update a home without it and sends nothing.
