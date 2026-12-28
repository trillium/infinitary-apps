# Gather chosen cards onto one page

FORK-475 planned and the captain approved, with "In the app on the fork, sharing the client page's drawing" and "Build part 1 with a careful review", a tool that gathers a few chosen cards onto one private page where the captain decides them together.
On the review of that part, the captain chose "Hold the tool until the page can open": until the page's own listener serves, the tool refuses and makes no note.

What the first mate and every crewmate are now told:

- A new tool, `gather_cards`, whose description is the one home of its rules: it takes 1 to 12 card ids, a title of at most 64 characters and an optional one-line why; the home refuses an unknown id by name and keeps a closed card read-only; the captain gets a note with Open the page and End the page; until the page is being served the call is refused and the cards go out with `emit_card` instead; the answer holds the page's id and the kept and refused ids, never its address; the same ids from the same task revise the note; a page ends when every card on it is closed, after 7 days, or when the captain ends it; and gathering decides nothing.
- A crewmate whose runtime serves app tools as commands reaches it as the card command's `gather` verb, with the same words, each tool they name (`emit_card`, `tasks`) said as its command and verb; the home's refusals name them the same way.
- Nothing else is said. The host keeps the page's key, checks each id, raises and withdraws the note, and refuses the call while no listener serves.

No sentence is removed or altered.
The first mate's fixed context grows by about 300 tokens (characters / 4) for the tool's name, description and parameters; the core prompt does not change.
