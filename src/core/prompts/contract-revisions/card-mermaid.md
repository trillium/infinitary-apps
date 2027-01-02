# A card's graph written as Mermaid text

The captain asked, of a graph on a card, "can we write mermaid graphs inside of" the app, and then that it be "simple and easily expressible. To an agent as well".

What the crewmate and the first mate are now told:

- One passage offers a graph as Mermaid text in a `<pre class="mermaid">`, with a small example, the kinds that read best, the four classes that color a node, how many boxes fit side by side on a phone, and what sends the card back.
- No sentence is removed or altered: a figure of boxes and wires may still be written as data, and any other figure is still drawn as SVG.

Homes: the passage is `src/core/prompts/fork_mermaidGuide.ts`, served at the end of the crewmate's cards guide and of the first mate's figures guide, and only while "Mermaid graphs in cards" is on.
The switch's line is the action catalog's (`src/shared/fork_cardMermaidActions.ts`).

The first mate's fixed context grows by the catalog line alone, about 60 tokens (characters / 4); its figures guide grows by about 280 when it is read.
