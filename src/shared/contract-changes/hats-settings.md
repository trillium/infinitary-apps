Adds the requests `inf:settings:hats:get` and `inf:settings:hats:set`, which read and write the Cursorless hats row, and the push `inf:settings:hats`, which carries the whole row after every write.
A row that cannot be read is the defaults, switched off.
A side without the change has no hats row, never sends the requests and ignores the push.
