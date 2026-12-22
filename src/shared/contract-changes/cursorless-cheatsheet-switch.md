Adds the requests `inf:settings:cursorless-cheatsheet:get` and `inf:settings:cursorless-cheatsheet:set`, which read and write the Cheatsheet panel switch of Settings, Keyboard, Cursorless, and the push `inf:settings:cursorless-cheatsheet`, which carries the whole row after every write.
The row is its own, beside the hats row, so a build that does not know it leaves the hat colors and shapes alone.
A view asks the requests of a home that lists this change and hears the push from it, so a window on another Mac reads and saves the same row.
A row that cannot be read is the default, which is on.
A side without the change has no such row, never sends the requests and ignores the push; a view says to update a home without it and sends nothing.
