import { afterEach, describe, expect, it, vi } from "vitest";
import { drawMermaidWhen } from "../prompts/fork_mermaidGuide";
import type { DeclaredCardInput } from "../session/tools";
import { lintCrewmateCard } from "./cardLint";
import { createEmitCardTool } from "./cardTool";
import { drawMermaid } from "./fork_cardMermaid";

/**
 * The captain's ask of January 2027: cards draw Mermaid graphs, "simple and
 * easily expressible. To an agent as well". An agent types Mermaid's own text
 * in a `<pre class="mermaid">`, and the card that goes up holds the drawing in
 * the app's colors; text Mermaid cannot draw comes back with the fix.
 */

const figure = (text: string) =>
  `<p>Words.</p><figure aria-label="Voice path"><pre class="mermaid">\n${text}\n</pre></figure>`;

afterEach(() => drawMermaidWhen(() => true));

describe("a Mermaid graph in a card's body", () => {
  it("is drawn from text typed as Mermaid's own, in the theme's colors, with its words kept to change it", async () => {
    const text = 'flowchart TD\n  mic["Mic<br/>in"] -->|a & b| agent(Agent):::lit';
    const body = await drawMermaid(figure(text));
    expect(body).toMatch(/^<p>Words\.<\/p><figure aria-label="Voice path"><svg /);
    expect(body).toContain('aria-label="Voice path"');
    expect(body).toContain("a &amp; b</text>");
    expect(body).toContain("--mermaid-mainBkg:var(--bg-2);");
    expect(body).toContain('fill="var(--accent-dim)" stroke="var(--accent)"');
    expect(body).not.toMatch(/(?:fill|stroke)="#/);
    expect(body).not.toMatch(/<style|<script|<pre/);
    const kept = body.match(/ data-mermaid="([^"]*)"/)?.[1];
    const words = { "&quot;": '"', "&lt;": "<", "&gt;": ">", "&amp;": "&" };
    expect(kept?.replace(/&\w+;/g, (entity) => words[entity as keyof typeof words])).toBe(text);
  });

  it("is drawn from a language-mermaid code block and with no figure around it, and leaves other code alone", async () => {
    const code = '<pre><code class="language-ts">const mermaid = 1;</code></pre>';
    const body = await drawMermaid(
      `${code}<pre><code class="language-mermaid">sequenceDiagram\n  A-&gt;&gt;B: hi</code></pre>`,
    );
    expect(body.startsWith(`${code}<figure aria-label="Graph 1"><svg `)).toBe(true);
    expect(await drawMermaid(code)).toBe(code);
  });

  it("is drawn a second time for a phone's column when it is wide, with one shown at a time", async () => {
    const steps = ["Mic", "Sound model", "Matcher", "Agent", "Speaker"];
    const body = await drawMermaid(
      figure(`flowchart LR\n  ${steps.map((step, at) => `s${at}[${step}]`).join(" --> ")}`),
    );
    const widths = [...body.matchAll(/data-inf-drawing="(\w+)"[^>]* viewBox="0 0 (\d+) /g)];
    expect(widths.map(([, drawing]) => drawing)).toEqual(["wide", "tall"]);
    expect(Number(widths[0]?.[2])).toBeLessThanOrEqual(750);
    expect(Number(widths[1]?.[2])).toBeLessThanOrEqual(320);
    expect(body).toMatch(/data-inf-drawing="tall"[^>]* style="display:none;/);
    expect(body.match(/<style data-inf-host-style/g)).toHaveLength(1);
  });

  it("is laid out slimmer for a phone when its boxes stand side by side", async () => {
    const boxes = ["Sound model", "Noise model", "Text to speech", "Deterministic matcher"];
    const body = await drawMermaid(
      figure(`flowchart TD\n${boxes.map((box, at) => `  in[In] --> b${at}[${box}]`).join("\n")}`),
    );
    const [, tall] = [...body.matchAll(/ viewBox="0 0 (\d+) /g)].map(([, width]) => Number(width));
    // 13 px words in a 320 px column stay at 11 px up to this width.
    expect(tall).toBeLessThanOrEqual(378);
  });

  it("keeps dark words on a light fill its author chose, in either theme", async () => {
    const body = await drawMermaid(figure("flowchart TD\n  a[A] --> b[B]\n  style a fill:#e1f5fe"));
    expect(body).toMatch(/data-id="a"[^>]* style="fill:#28253d;[^"]*"><rect[^>]* fill="#e1f5fe"/);
    expect(body).not.toMatch(/data-id="b"[^>]* style="fill:/);
  });

  it.each([
    [
      "an unclosed label",
      "flowchart TD\n  a[Mic --> b",
      /"Voice path": Error at line 2, column 4: /,
    ],
    ["no kind", "mic --> agent", /Open it with its kind, such as flowchart TD/],
    ["a kind no card draws", 'pie\n  "a": 1', /a card draws no Mermaid pie; draw that figure/],
    [
      "an icon the drawing would spell out",
      "flowchart TD\n  a[fa:fa-user me]",
      /Icons .* shown as written\.$/,
    ],
    [
      "boxes too many to read on a phone, each with its line",
      `flowchart TD\n  ${Array.from({ length: 12 }, (_, at) => `root --> child${at}[A long enough label ${at}]`).join("\n  ")}`,
      /laid out for a phone it is \d+ units wide, and past 378 its words would draw under 11 px there\. Widest part: "A long enough label 0" \(line 2\), .*"A long enough label 11" \(line 13\)\. Put fewer side by side/,
    ],
    [
      "too many participants, their names first",
      "sequenceDiagram\n  participant A as First mate\n  A->>B: 1\n  B->>C: 2\n  C->>D: 3\n  D->>E: 4\n  E->>F: 5\n  F->>G: 6",
      /Widest part: "First mate" \(line 2\), "B" \(line 3\), .*"G" \(line 8\)\./,
    ],
  ])("goes back to its author with the fix for %s", async (_fault, text, said) => {
    await expect(drawMermaid(figure(text))).rejects.toThrow(said);
  });

  it("goes back to its author while the switch is off", async () => {
    drawMermaidWhen(() => false);
    await expect(drawMermaid(figure("flowchart TD\n  a --> b"))).rejects.toThrow(
      'Card refused: Mermaid graph "Voice path": Mermaid graphs in cards are turned off in Settings.',
    );
    expect(await drawMermaid("<p>No graph.</p>")).toBe("<p>No graph.</p>");
  });

  it("reaches the first mate's card drawn, where its lint reads the drawing", async () => {
    const onCard = vi.fn((_card: DeclaredCardInput) => "card-fm-voice");
    const tool = createEmitCardTool(onCard, lintCrewmateCard, { role: "firstmate" });
    await tool.run({
      title: "How your voice reaches the agent",
      body: figure("flowchart TD\n  mic[Mic] --> agent[Agent]"),
    });
    expect(onCard.mock.calls[0]?.[0].body).toMatch(/<figure aria-label="Voice path"><svg /);
  });
});
