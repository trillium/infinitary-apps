Adds the requests `inf:settings:project-cards:get` and `inf:settings:project-cards:set`, which read and write the Project cards switch of Settings, General, and the push `inf:settings:project-cards`, which carries the whole row after every write.
The row is its own, so a build that does not know it leaves every other setting alone.
A view asks the requests of a home that lists this change and hears the push from it, so a window on another Mac reads and saves the same row.
A row that cannot be read is the default, which is on.
A side without the change has no such row, never sends the requests and ignores the push; a view says to update a home without it and sends nothing.
