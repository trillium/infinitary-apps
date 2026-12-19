# Hats: type at the cursor in input boxes

The hats settings row (`inf:settings:hats:get` and `inf:settings:hats:set`) gains an optional field `typeAtCursor`, a boolean that is on when missing.
An older side that sends the row without it leaves the switch on, and one that reads the row ignores the field.
