Adds the requests `inf:settings:hats:get` and `inf:settings:hats:set`, which read and write the Cursorless hats row, and the push `inf:settings:hats`, which carries the whole row after every write.
A view asks the requests of a home that lists this change and hears the push from it, so a window on another Mac reads and saves the same row.
A row that cannot be read is the defaults.
A side without the change has no hats row, never sends the requests and ignores the push; a view says to update a home without it and sends nothing.
