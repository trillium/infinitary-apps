Adds the requests `inf:settings:card-button-words:get` and `inf:settings:card-button-words:set`, which read and write the switch of Settings, Keyboard for saying a card's button, and the push `inf:settings:card-button-words`, which carries the whole row after every write.
The row is its own, beside the hats row.
A view asks the requests of a home that lists this change and hears the push from it, so a window on another computer reads and saves the same row.
A row that cannot be read is the default, which is on.
A side without the change has no such row, never sends the requests and ignores the push; a view says to update a home without it, sends nothing and leaves the buttons unsaid.
Also adds `inf:keyboard:talon-state`, the window page's report to its own main process of the shown card's buttons; it never crosses to another computer.
