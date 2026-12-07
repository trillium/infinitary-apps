# Rail widths

`inf:settings:layout:get`, `inf:settings:layout:set` and the layout in `shell.preferences` take a new optional field, `railWidths`, the width in px each side rail was dragged to (`left` and `right`, each optional).
A layout without `railWidths` draws both rails at the default width.
A home that does not list this change parses a layout carrying `railWidths` strictly and refuses it, so a window sends `railWidths` only when the person resized a rail.
A save that omits `railWidths` keeps the saved widths; `railWidths: {}` clears them.
Against a home that does not list this change, a window drops `railWidths` before sending, and the home's answer carries none, so a dragged rail returns to its default width there until the home is built with the change.
The home leaves `railWidths` out of the layout it sends a view whose hello does not list this change, in the preferences push and in the layout answers, read and save, so that view's strict layout still parses.
The home also leaves `railWidths` out of a layout save it asks of such a window (a first mate's change of that computer's panels), so that window's strict layout still accepts the save.
