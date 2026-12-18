# Export one card as a page

FORK-724 planned and the captain approved, with "route one-app" and "careful review for card-export", a tool that writes one card, open or closed, as a single self-contained page.

What the first mate and every crewmate are now told:

- A new tool, `export_card`, whose description is the one home of its rules: it takes a card id and an `.html` file name to write inside the folder the agent works in; the page holds the card's title and sender, its body drawn in a frame that runs nothing, its pictures and stored diagrams inline, and its buttons as labels with the default marked; it never holds the thread, the captain's typed answers, paths, models or accounts; it refuses an unknown id, a name that is not an `.html` file, a folder that is not the working folder, a card the host raised, and every export while Settings, General turns card export off. The first mate's form takes no folder.
- A crewmate whose runtime serves app tools as commands reaches it as the card command's `export` verb, with the card id first and `--out` for the file.
- Nothing else is said. The host draws the page and checks the target.

No sentence is removed or altered.
The first mate's fixed context grows by about 250 tokens (characters / 4) for the tool's name, description and parameters; the core prompt does not change.
