The Cursorless hats row (`inf:settings:hats:get`, `inf:settings:hats:set` and the push `inf:settings:hats`) may carry `stability`, Settings' Hat stability: `greedy`, `balanced` or `stable`; without it the hats are greedy.
A view without this change is not sent the field, and a build from before it still reads the rest of the hats row, which keeps it in a row of its own; a hats row such a view saves keeps the saved stability.
A view asks a home without this change to save a hats row only without the field, and otherwise says to update Infinitary there.
