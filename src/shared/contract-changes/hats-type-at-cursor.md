Adds the requests `inf:settings:type-at-cursor:get` and `inf:settings:type-at-cursor:set`, which read and write whether Cursorless commands type at the cursor in an input box.
The switch is a row of its own, kept only while it is off, and the hats row (`inf:settings:hats:get`, `inf:settings:hats:set`) is unchanged.
A home without the change has no such request, so a window asks only a home that lists this change and says to update one that does not.
A window without the change never asks, and every side reads the hats row as before.
