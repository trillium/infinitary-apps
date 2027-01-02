# Mermaid graphs in cards

An agent writes a card's graph as Mermaid text, and the card that goes up holds it drawn:

```html
<figure aria-label="How your voice reaches the agent">
<pre class="mermaid">
flowchart TD
  mic[Mic] --> model[Sound model]
  model -->|a phrase| agent(Agent):::lit
</pre>
</figure>
```

A `<pre><code class="language-mermaid">` block is read the same way, and a block outside a figure gets one.
The text is typed as Mermaid's documentation writes it: arrows need no escaping, and `<br/>` breaks a label's line.

## Who draws it

The home does, as the card arrives (`src/core/pi/fork_cardMermaid.ts`), with Mermaid's own library.
Version 13 of `mermaid` draws an SVG with no browser and brings no other package, so the main process loads it at the first graph.
Three places ask for it: a crewmate's card (`crewToolHooks.ts`), the first mate's card (`createEmitCardTool`) and a change story's own part and sections (`changePublication.ts`).
A computer that runs work sends the text as it is, so an older one's cards draw too, and every window, phone and shared page reads a still drawing.

## How it looks

Mermaid reads each of its colors from a CSS variable, and the drawing's own `style` sets those to the app's tokens, so a graph follows the theme.
The words are 13 px in the app's own face.
In a flowchart, a state or a class diagram the classes `lit`, `ok`, `warn` and `danger` color a node as the design system does; an author's own light fill keeps dark words in either theme.
Diagram text sets no theme, type or look: Mermaid passes over those settings.

A graph is laid out to fit the usual card's 750 units, its boxes closer than Mermaid's own spacing.
No word of it is ever under 11 px, in a phone's 320 px column or a window's.
One that would shrink past that on a phone, 378 units wide when its words are 13 px, is laid out again for the phone's column:
first top to bottom with the same boxes, then with slimmer boxes, closer together, whose words wrap at 90, 72 and 60 px, and the first that fits is kept.
The card then holds both drawings,
and the size rule of a diagram's two drawings (`sizeRuleOf`,
`docs/card-authoring.md`,
"Narrow cards") shows the wide one only in a column where its smallest words stay at 11 px.
A graph too wide for the usual card too shows only its phone drawing.

A card draws Mermaid's flowchart, sequence, state, class, entity relationship, requirement, mindmap, git and gantt kinds.
Its charts keep light fills under the theme's light words, and a timeline is always too wide for a phone, so an agent draws those as SVG.

## What goes back to the author

A card is refused, with the graph's name and the fix, when:

- Mermaid cannot read the text: its own message names the line, the column and what it expected;
- the drawing would leave something out or spell it out, such as an icon, a formula or a link that is no web address;
- no layout fits a phone: the message names the words side by side in the widest row, each with its line, and says to put fewer there, shorten or break their words, or split the graph;
- its kind is one no card draws, or the switch is off.

The drawing keeps its text in `data-mermaid`, so an agent that reads the card later changes the text and sends it again.

## The switch

"Mermaid graphs in cards" in Settings, General is on by default, and is the settings row `card-mermaid` (`src/core/storage/fork_cardMermaid.ts`).
The cards guide of a crewmate and the figures guide of the first mate say how to write a graph (`src/core/prompts/fork_mermaidGuide.ts`) while it is on.
A computer that runs work answers the guide from its own build and does not read the switch,
so a crewmate there may still write a graph while it is off;
the home then refuses the card and says to draw it as SVG.
