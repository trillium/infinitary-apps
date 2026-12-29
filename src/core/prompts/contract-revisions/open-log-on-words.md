# The first mate opens its log on the captain's devices

The captain refused a card that asked them to make a log link per device by hand ("find a way to do this for me").
`app_change` gains the action `open-log`, with the optional value `on`: a computer's name, `iphone` or `phone:<name>`.

What the first mate is now told:

- `app_state`'s line for `open-log` says when to run it, to cite the captain's words with `from`, that a phone needs one press on the card the app puts up, that no link ever comes back, and that the captain is never asked to make or copy one.
  Its current value lists each device's link with when it was made and last read, and whether the web view that serves the page is on.
- The answer says the log opened in the browser on a named computer, or why it did not and that the card is up.

Homes: the rule is the catalog line's; the `app_change` description gains only the action's name in its list.
The fixed context grows by that name, about 4 tokens, inside the budget (`tests/firstmate-fixed-context.test.ts`).
