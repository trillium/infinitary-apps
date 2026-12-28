One search over open and ended cards, through a new request, `inf:cards:search`, which takes a JSON filter, a page size and the cursor of the page before, and answers a page of cards, newest first, with the cursor of the next one.
The filter crosses as it was written and the core reads it, so a refusal names the field, value or operator it does not know.
`inf:cards:list` takes an optional object whose `listed` also answers the open cards an automation's run card lists in their place, which the list otherwise leaves out, so a program can open one that a search or a task's cards named.
A home without the change refuses both as requests it does not know, and its connected programs list open cards and one task's cards as before.
