# Bring the window to the front when a window command runs

`inf:window:run` takes an optional second word, `true`, which asks the window on the first mate's own computer to come to the front before it runs the command; `infinitary-axi window run <id> --front` sends it.
Only the same build's `infinitary-axi` sends the word, and an older home refuses a request with a second word, so the word is never sent to a home that does not know it.
