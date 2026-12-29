A card page's note carries two host operations, `open-card-page` and `end-card-page`, whose argument is the page's id, and `inf:cards:act` answers Open the page with an open effect whose target is `card-page` and whose `cardPage.address` is the address for this device's browser.
That answer is the only place the page's key is shown, and only to the view that pressed the button.
A view that lists this change draws the note's Open the page and End the page and opens the address; a view without it gets the note with no buttons.
A work request, `inf:work:gather-cards`, carries the `gather_cards` tool from a computer that runs work to its home; a home without it leaves the tool unserved there.
