/**
 * What the cards guides say about a graph written as Mermaid text, and the
 * switch "Mermaid graphs in cards" (Settings, General) as the guides and the
 * drawer (`../pi/fork_cardMermaid.ts`) read it, so a guide never offers what
 * the home would not draw (docs/fork_card-mermaid.md).
 */

// i18n-exempt: served only to models
export const MERMAID_GUIDE = `MERMAID GRAPHS A graph - a flow, a sequence, states, classes or tables and their relations - is simplest written as Mermaid text, which the app draws in theme colors before the card shows: <figure aria-label="What it shows"><pre class="mermaid">
flowchart TD
  mic[Mic] --> model[Sound model]
  model -->|a phrase| agent(Agent):::lit
</pre></figure>. Write the text as Mermaid's documentation does, arrows unescaped, with <br/> for a line break in a label; flowchart, sequenceDiagram, stateDiagram-v2, classDiagram and erDiagram read best. In a flowchart, a state or a class diagram, :::lit marks the one node that matters, and :::ok, :::warn and :::danger real state; set no theme and no colors of your own. The app lays a wide graph out again for a phone, so keep to about four boxes or participants side by side, with short words. Text Mermaid cannot read, or a graph whose words would still fall under 11px on a phone, refuses the card with the lines at fault and the fix. To change a graph already drawn, send its text again: the drawing keeps it in its data-mermaid.`;

let draws: () => boolean = () => true;

/** Binds the switch, read at each use so a change needs no restart. A computer that runs work never binds it: its home draws, and refuses a graph while the switch is off. */
export function drawMermaidWhen(read: () => boolean): void {
  draws = read;
}

export function drawsMermaid(): boolean {
  return draws();
}

/** The passage a guide on drawing figures carries while the app draws such graphs. */
export function mermaidPassage(): string[] {
  return draws() ? [MERMAID_GUIDE] : [];
}
