# Hats: type at the cursor in input boxes

The hats settings row (`inf:settings:hats:get`, `inf:settings:hats:set` and the push `inf:settings:hats`) may carry an optional field `typeAtCursor`, which is only ever `false`: the key is left out while the switch is on.
A home or window without this change reads a row that carries it as malformed, so it matters only after a person turns the switch off; until then no side sees a difference.
A window without the change never sends it, and a home without it refuses a save that carries it, saying the save failed.
