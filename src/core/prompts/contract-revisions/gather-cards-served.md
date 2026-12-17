# The gather tool's page is served

FORK-475's approved plan has the home serve the page `gather_cards` makes, which decides its cards as the captain, at most 8 pages at once.

What changes in what the first mate and every crewmate are told about `gather_cards`:

- Removed: "until the page is being served the call is refused and you show the cards with `emit_card` instead", since the page is served now.
- Added: the captain decides the cards on that page as they would in the window, and at most 8 pages are up at once, another being refused until one ends.

The tool's parameters and their limits are unchanged.
The first mate's fixed context grows by about 15 tokens (characters / 4); the core prompt does not change.
