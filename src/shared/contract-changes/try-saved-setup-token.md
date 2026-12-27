Adds two sign-in orders, `inf:sign-ins:try-saved-setup-token` and `inf:sign-ins:read-saved-setup-token`, so a saved Claude setup token can be tried on a computer whose sign-in is refused or missing before the once-more card is raised.
The token rides once inside a secret order and is never logged. The try order writes it into that computer's token folder and adopts it, or answers that it was refused. The read order returns one saved token so it can be tried on another computer.
An older computer does not list this change, so it is not asked, and that saved token counts as refused.
