# The first mate opens the project map and draws it on a card

FORK-2075 builds the project map's canvas, which the captain asked for as a view of the map and approved on FORK-1027's plan: a Map view on the task board, "also opened by asking the first mate, who can draw it on a card".

What the first mate is now told, each in its one home in the catalog `app_state` serves:

- The `show-project-map` action's own description: open the project map in the captain's window when they ask to see it, on every project or, with `project` (its id, key or name), on one project's gates and the tasks under them. It changes nothing and makes no card, and it points to the read below for a card.
- The `project.canvas` read's own description: the project map as a card's figure, every project by stage or one project's gates, results and tasks, to put in a card's body exactly as it is; the card draws it and the captain opens it to pan and zoom.

Both refuse in words while Project map is off in Settings, and for a project the record does not hold.
No served sentence is removed or altered.
The fixed context does not change: the catalog and its reads are read through `app_state`.
