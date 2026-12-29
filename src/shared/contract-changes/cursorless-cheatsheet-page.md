Adds the requests `inf:settings:cursorless-cheatsheet-page:get` and `inf:settings:cursorless-cheatsheet-page:set`, which read and write the Cheatsheet page address of Settings, Keyboard, Cursorless, and the push `inf:settings:cursorless-cheatsheet-page`, which carries the whole row after every write.
The row is its own, beside the hats row, so a build that does not know it leaves the hat colors and shapes alone.
A view asks the requests of a home that lists this change and hears the push from it, so a window on another computer opens the same page.
A row that cannot be read has no address, so the Open Cursorless cheatsheet command says where to save one.
A side without the change has no such row, never sends the requests and ignores the push; a view says to update a home without it and sends nothing.
