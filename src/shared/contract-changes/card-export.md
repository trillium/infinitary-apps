A work request, `inf:work:export-card`, carries the `export_card` tool from a computer that runs work to its home, which answers with one self-contained page of one card.
The home also holds the switch for it, `inf:settings:card-export:get` and `inf:settings:card-export:set`, which Settings → General and the first mate's `card-export` action read and change; a window controlling a home without them leaves the row out.
A home without the change leaves the tool unserved there, so a crewmate on that computer has no `export` verb on the card command.
The computer writes the page into the folder its shell is in; the request carries only the card's id.
