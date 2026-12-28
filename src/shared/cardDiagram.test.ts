import { describe, expect, it } from "vitest";
import { DiagramRefusedError, drawCardDiagrams } from "./cardDiagram";

// FORK-99, part card-diagrams: a card figure written as data is drawn by the app,
// a fault refuses the card with its fix, and crossings are only named.

const figure = (data: unknown, label = "Flow") =>
  `<p>Intro.</p><figure aria-label="${label}"><script type="application/json" data-inf-diagram>${JSON.stringify(data)}</script></figure>`;

const refusalOf = (body: string): string[] => {
  try {
    drawCardDiagrams(body);
  } catch (error) {
    if (error instanceof DiagramRefusedError) return error.refusals;
    throw error;
  }
  return [];
};

const flow = {
  boxes: [
    {
      id: "agent",
      title: "Agent",
      lines: ["writes the data"],
      place: { at: [40, 40] },
      width: 180,
    },
    {
      id: "app",
      title: "App",
      lines: ["draws it"],
      place: { near: { of: "agent", side: "right", gap: 90 } },
      width: 180,
      lit: true,
      state: "ok",
    },
    { id: "card", title: "Card", place: "aside", width: 140, state: "warn" },
  ],
  frames: [{ id: "host", title: "Host", contains: ["app", "card"] }],
  wires: [
    { from: "agent", to: "app", label: "emit" },
    { from: "app", to: "card", dashed: true },
  ],
};

describe("drawCardDiagrams", () => {
  it("replaces the block with inline SVG in theme tokens and keeps the figure", () => {
    const { body, notes } = drawCardDiagrams(figure(flow));
    expect(body).toMatch(
      /^<p>Intro\.<\/p><figure aria-label="Flow"><svg viewBox="[^"]+" width="\d+"/,
    );
    expect(body).not.toContain("data-inf-diagram");
    expect(body).not.toContain("<script");
    expect(body).toContain("var(--accent-dim)");
    expect(body).toContain("var(--ok)");
    expect(body).toContain("var(--warn)");
    expect(body).toContain(">emit</text>");
    expect(body).toContain('stroke-dasharray="5 4"');
    expect(body).toMatch(/<\/svg><\/figure>$/);
    // This flow places boxes at a point and near another, so it has no top-to-bottom drawing.
    expect(notes).toEqual([expect.stringContaining("keeps one drawing")]);
  });

  it("leaves a body with no block exactly as it was", () => {
    const plain = '<figure aria-label="x"><svg viewBox="0 0 10 10"></svg></figure>';
    expect(drawCardDiagrams(plain)).toEqual({ body: plain, notes: [] });
  });

  it("escapes text the author wrote", () => {
    const { body } = drawCardDiagrams(
      figure({ boxes: [{ id: "a", title: "A <b> & c", place: { at: [40, 40] } }] }),
    );
    expect(body).toContain("A &lt;b&gt; &amp; c");
    expect(body).not.toContain("<b>");
  });

  it("refuses a box over a box with the fix, and accepts it when the box names it in covers", () => {
    const overlapping = (covers?: string[]) =>
      figure({
        boxes: [
          { id: "a", title: "A", place: { at: [40, 40] }, width: 200 },
          {
            id: "b",
            title: "B",
            place: { at: [80, 50] },
            width: 200,
            ...(covers ? { covers } : {}),
          },
        ],
      });
    const refusals = refusalOf(overlapping());
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toMatch(
      /box a overlaps box b\. Move one with place near or at, or name the other in covers/,
    );
    expect(refusalOf(overlapping(["a"]))).toEqual([]);
  });

  it("refuses a box over a frame's title", () => {
    const covering = refusalOf(
      figure({
        boxes: [
          { id: "in", title: "In", place: { at: [40, 100] }, width: 160 },
          { id: "out", title: "Out", place: { at: [60, 60] }, width: 160 },
        ],
        frames: [{ id: "f", title: "Frame", contains: ["in"] }],
      }),
    );
    expect(covering.join(" ")).toMatch(
      /box out covers the title of frame f\. Move the box, or add it to that frame's contains/,
    );
  });

  it("refuses a wire through a box when the only way in passes through its neighbours", () => {
    const grid = [0, 1, 2].flatMap((row) =>
      [0, 1, 2].map((column) => ({
        id: `g${row}${column}`,
        title: `G${row}${column}`,
        width: 160,
        place: { at: [40 + column * 170, 40 + row * 54] },
      })),
    );
    const through = refusalOf(
      figure({
        boxes: [...grid, { id: "out", title: "Out", place: { at: [700, 40] } }],
        wires: [{ from: "out", to: "g11" }],
      }),
    );
    expect(through).toContain(
      'Diagram "Flow": wire out->g11 runs through box g12. Move that box off the line, or set the wire\'s sides.',
    );
  });

  it("refuses a title cut mid-word and names the width that fits", () => {
    const refusals = refusalOf(
      figure({
        boxes: [
          { id: "a", title: "Reconciliation-orchestrator", place: { at: [40, 40] }, width: 100 },
        ],
      }),
    );
    expect(refusals[0]).toMatch(/box a's title is cut mid-word\. Set width \d+\./);
  });

  it("refuses a drawing wider than 750 units so its type never draws under 11 px", () => {
    const refusals = refusalOf(
      figure({
        boxes: [
          { id: "a", title: "A", place: { at: [40, 40] } },
          { id: "b", title: "B", place: { at: [600, 40] } },
        ],
      }),
    );
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toMatch(/is \d+ units wide; past 750 its text would draw under 11 px/);
  });

  it("names a crossing without refusing the card", () => {
    const { notes } = drawCardDiagrams(
      figure({
        boxes: [
          { id: "a", title: "A", place: { at: [40, 40] }, width: 120 },
          { id: "b", title: "B", place: { at: [400, 200] }, width: 120 },
          { id: "c", title: "C", place: { at: [400, 40] }, width: 120 },
          { id: "d", title: "D", place: { at: [40, 200] }, width: 120 },
        ],
        wires: [
          { from: "a", to: "b", sides: ["right", "top"] },
          { from: "c", to: "d", sides: ["left", "right"] },
        ],
      }),
    );
    expect(notes.join(" ")).toMatch(/Diagram "Flow": wire a->b crosses wire c->d/);
  });

  it("refuses a block that is not JSON, naming the fields", () => {
    const refusals = refusalOf(
      '<figure aria-label="x"><script type="application/json" data-inf-diagram>{boxes:</script></figure>',
    );
    expect(refusals[0]).toMatch(/is not JSON/);
    expect(refusals[0]).toMatch(/boxes \(id, title, lines up to 6, place/);
  });

  it("refuses an unknown field, two lit boxes and a wire to a missing box", () => {
    expect(
      refusalOf(figure({ boxes: [{ id: "a", title: "A", place: "aside", colour: "red" }] })).join(
        " ",
      ),
    ).toMatch(/boxes\.0.*colour/);
    expect(
      refusalOf(
        figure({
          boxes: [
            { id: "a", title: "A", place: { at: [40, 40] }, lit: true },
            { id: "b", title: "B", place: { at: [300, 40] }, lit: true },
          ],
        }),
      ),
    ).toEqual(['Diagram "Flow" lights 2 boxes; light one at most, the figure\'s one focal point.']);
    expect(
      refusalOf(
        figure({
          boxes: [{ id: "a", title: "A", place: { at: [40, 40] } }],
          wires: [{ from: "a", to: "zz" }],
        }),
      ),
    ).toEqual(['Diagram "Flow": wire a->zz ends at zz, which is not a box.']);
  });

  it("refuses a block outside a labelled figure and one that is not application/json", () => {
    const data = JSON.stringify({ boxes: [{ id: "a", title: "A", place: "aside" }] });
    expect(
      refusalOf(`<div><script type="application/json" data-inf-diagram>${data}</script></div>`)[0],
    ).toMatch(/directly inside a <figure> that has an aria-label/);
    expect(
      refusalOf(
        `<figure><script type="application/json" data-inf-diagram>${data}</script></figure>`,
      )[0],
    ).toMatch(/directly inside a <figure> that has an aria-label/);
    expect(
      refusalOf(`<figure aria-label="x"><script data-inf-diagram>${data}</script></figure>`)[0],
    ).toMatch(/type="application\/json"/);
  });

  it("refuses a wire label the router finds no clear spot for, and names the fix", () => {
    const refusals = refusalOf(
      figure({
        boxes: [
          { id: "a", title: "A", place: { at: [40, 40] } },
          { id: "b", title: "B", place: { near: { of: "a", side: "right", gap: 30 } } },
        ],
        wires: [{ from: "a", to: "b", label: "a label far too long for this gap" }],
      }),
    );
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toMatch(/label of wire a->b has no clear spot.*Shorten the label/);
  });

  it("draws two diagrams in one card and names each fault with its figure's label", () => {
    const good = figure({ boxes: [{ id: "a", title: "A", place: { at: [40, 40] } }] }, "First");
    const bad = figure(
      {
        boxes: [
          { id: "a", title: "A", place: { at: [40, 40] }, width: 200 },
          { id: "b", title: "B", place: { at: [60, 50] }, width: 200 },
        ],
      },
      "Second",
    );
    expect(drawCardDiagrams(good + good).body.match(/<svg /g)).toHaveLength(2);
    expect(refusalOf(good + bad)[0]).toMatch(/^Diagram "Second": box a overlaps box b/);
  });

  it("refuses a box over a box even when more than twenty crossings come first", () => {
    const count = 8;
    const left = Array.from({ length: count }, (_, index) => ({
      id: `l${index}`,
      title: `L${index}`,
      place: { at: [40, 40 + index * 60] },
      width: 120,
    }));
    const right = Array.from({ length: count }, (_, index) => ({
      id: `r${index}`,
      title: `R${index}`,
      place: { at: [400, 40 + index * 60] },
      width: 120,
    }));
    const wires = left.map((box, index) => ({
      from: box.id,
      to: `r${count - 1 - index}`,
      sides: ["right", "left"],
    }));
    const stray = { id: "stray", title: "Stray", place: { at: [450, 60] }, width: 120 };
    const refusals = refusalOf(figure({ boxes: [...left, ...right, stray], wires }));
    expect(refusals.join(" ")).toMatch(/box r0 overlaps box stray|box stray overlaps box r0/);
    const { notes } = drawCardDiagrams(figure({ boxes: [...left, ...right], wires }));
    const warned = notes.filter((note) => !note.includes("keeps one drawing"));
    expect(warned.at(-1)).toMatch(/^Diagram "Flow": and \d+ more\.$/);
    expect(warned.length).toBeLessThanOrEqual(21);
  });

  it("refuses a frame title wider than its frame and counts it in the drawing's size", () => {
    const refusals = refusalOf(
      figure({
        boxes: [{ id: "a", title: "A", place: { at: [40, 40] }, width: 100 }],
        frames: [
          { id: "f", title: "A frame title far wider than the one box it holds", contains: ["a"] },
        ],
      }),
    );
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toMatch(
      /the title of frame f needs \d+ units and its frame is \d+\. Shorten the title/,
    );
  });

  it("measures a frame title at the 11 px it is drawn at, so one that fits is not refused", () => {
    // One default 220-wide box gives a 256-wide frame; 34 cells at 6.6 plus 24 inset is 248.4,
    // which fits, where the 12.5 px measure (7.5 a cell) would call it 279.
    const frameOf = (title: string) =>
      figure({
        boxes: [{ id: "a", title: "A", place: { at: [40, 40] } }],
        frames: [{ id: "f", title, contains: ["a"] }],
      });
    expect(refusalOf(frameOf("x".repeat(34)))).toEqual([]);
    expect(refusalOf(frameOf("x".repeat(36)))[0]).toMatch(/the title of frame f needs/);
  });

  it("draws an idle state as an unfilled ring and the others as filled dots", () => {
    const { body } = drawCardDiagrams(
      figure({
        boxes: [
          { id: "a", title: "A", place: { at: [40, 40] }, width: 140, state: "idle" },
          { id: "b", title: "B", place: { at: [260, 40] }, width: 140, state: "danger" },
        ],
      }),
    );
    expect(body).toContain('style="fill:none;stroke:var(--idle)"');
    expect(body).toContain('style="fill:var(--danger)"');
  });
});

// FORK-116, part tall-step-diagrams: a wide step diagram also draws top to bottom for a narrow card.
describe("drawCardDiagrams, tall drawing", () => {
  const steps = {
    boxes: [
      {
        id: "write",
        title: "Write the change",
        lines: ["edit the files"],
        place: "step",
        width: 110,
      },
      { id: "lint", title: "Lint", lines: ["biome and types"], place: "step", width: 110 },
      { id: "test", title: "Test", lines: ["unit files"], place: "step", width: 110 },
      { id: "build", title: "Build", lines: ["bundle the app"], place: "step", width: 110 },
      { id: "ship", title: "Ship", lines: ["push the branch"], place: "step", width: 110 },
    ],
    wires: [
      { from: "write", to: "lint" },
      { from: "write", to: "test" },
      { from: "lint", to: "build" },
      { from: "test", to: "build" },
      { from: "build", to: "ship" },
    ],
  };

  it("draws the wide drawing and a hidden tall one with the host's size rule", () => {
    const { body } = drawCardDiagrams(figure(steps));
    expect(body.match(/<svg /g)).toHaveLength(2);
    expect(body).toMatch(
      /<svg data-inf-drawing="wide" data-inf-pair="[a-z0-9]+" viewBox="[^"]+" width="\d+/,
    );
    expect(body).toMatch(
      /<svg data-inf-drawing="tall" data-inf-pair="[a-z0-9]+" style="display:none"/,
    );
    const tall = /<svg data-inf-drawing="tall"[^>]*viewBox="(-?\d+) (-?\d+) (\d+) (\d+)"/.exec(
      body,
    );
    expect(Number(tall?.[3])).toBeLessThanOrEqual(320);
    const wideWidth = Number(
      /<svg data-inf-drawing="wide"[^>]*viewBox="-?\d+ -?\d+ (\d+) \d+"/.exec(body)?.[1],
    );
    expect(wideWidth).toBeGreaterThan(327);
    const rule = /<style data-inf-host-style>([^<]*)<\/style>/.exec(body)?.[1] ?? "";
    expect(rule).toContain(`max-width:${Math.floor(wideWidth * 0.88 * 100) / 100}px`);
    expect(rule).toContain('[data-inf-drawing="tall"]{display:block!important}');
    expect(rule).toContain('[data-inf-drawing="wide"]{display:none!important}');
    expect(body.match(/<style/g)).toHaveLength(1);
    expect(body.indexOf("<style")).toBeLessThan(body.indexOf("</figure>"));
  });

  it("keeps one drawing when the wide one fits a phone", () => {
    const { body } = drawCardDiagrams(
      figure({
        boxes: [
          { id: "a", title: "A", place: "step", width: 80 },
          { id: "b", title: "B", place: "step", width: 80 },
        ],
        wires: [{ from: "a", to: "b" }],
      }),
    );
    expect(body.match(/<svg /g)).toHaveLength(1);
    expect(body).not.toContain("data-inf-drawing");
    expect(body).not.toContain("<style");
  });

  it("keeps one drawing for a box placed at a point and says why", () => {
    const { body, notes } = drawCardDiagrams(
      figure({
        boxes: [
          { id: "a", title: "A", place: { at: [40, 40] } },
          { id: "b", title: "B", place: "step" },
          { id: "c", title: "C", place: "step" },
        ],
        wires: [{ from: "b", to: "c" }],
      }),
    );
    expect(body.match(/<svg /g)).toHaveLength(1);
    expect(body).not.toContain("<style");
    expect(notes.join(" ")).toContain('keeps one drawing: only boxes placed "step" or "aside"');
  });

  it("names each drawing a fault is in, so a label too long for both is named twice", () => {
    const refusals = refusalOf(
      figure({
        boxes: [
          { id: "a", title: "A", place: "step", width: 300 },
          { id: "b", title: "B", place: "step", width: 300 },
        ],
        wires: [
          { from: "a", to: "b", label: "a very long label that cannot fit a phone column at all" },
        ],
      }),
    );
    expect(refusals.join(" ")).toContain("(top-to-bottom drawing)");
    expect(refusals.join(" ")).toContain("(left-to-right drawing)");
  });

  it("names the left-to-right drawing when a fault is only there", () => {
    const refusals = refusalOf(
      figure({
        boxes: [
          { id: "a", title: "Thisistoolongtofitwhole", place: "step", width: 100 },
          { id: "b", title: "B", place: "step", width: 400 },
          { id: "c", title: "C", place: "step", width: 400 },
        ],
        wires: [
          { from: "a", to: "b" },
          { from: "b", to: "c" },
        ],
      }),
    );
    expect(refusals.join(" ")).toContain("(left-to-right drawing)");
    expect(refusals.join(" ")).not.toContain("(top-to-bottom drawing)");
  });

  it("keeps the wide drawing alone, and says why, when only the top-to-bottom drawing has a fault", () => {
    const { body, notes } = drawCardDiagrams(
      figure({
        boxes: [
          { id: "a", title: "Abcdefghijklmnopqrstuvwxyzabcd", place: "step", width: 300 },
          { id: "b", title: "B", place: "step", width: 300 },
        ],
        wires: [{ from: "a", to: "b" }],
      }),
    );
    expect(body.match(/<svg /g)).toHaveLength(1);
    expect(body).not.toContain("data-inf-drawing");
    expect(body).not.toContain("<style");
    expect(notes.join(" ")).toContain("keeps one drawing: its top-to-bottom drawing");
  });

  it("draws a flow whose wires skip a level in both drawings", () => {
    const { body } = drawCardDiagrams(
      figure({
        boxes: [
          { id: "a", title: "Start", place: "step", width: 150 },
          { id: "b", title: "Middle", place: "step", width: 150 },
          { id: "c", title: "Finish", place: "step", width: 150 },
        ],
        wires: [
          { from: "a", to: "b" },
          { from: "b", to: "c" },
          { from: "a", to: "c" },
        ],
      }),
    );
    expect(body.match(/<svg /g)).toHaveLength(2);
    // Every point of every routed path lies inside its drawing's viewBox, so no detour is clipped.
    for (const svg of body.match(/<svg [\s\S]*?<\/svg>/g) ?? []) {
      const [x = 0, y = 0, width = 0, height = 0] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? "")
        .split(" ")
        .map(Number);
      for (const path of svg.matchAll(/<path d="(M[^"]+)" fill="none"/g)) {
        const numbers = (path[1]?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
        for (let index = 0; index + 1 < numbers.length; index += 2) {
          expect(numbers[index]).toBeGreaterThanOrEqual(x);
          expect(numbers[index]).toBeLessThanOrEqual(x + width);
          expect(numbers[index + 1]).toBeGreaterThanOrEqual(y);
          expect(numbers[index + 1]).toBeLessThanOrEqual(y + height);
        }
      }
    }
  });

  it("gives two diagrams drawn by separate calls different pairs, so one's size rule never switches the other", () => {
    const pairOf = (label: string) =>
      /data-inf-pair="([a-z0-9]+)"/.exec(drawCardDiagrams(figure(steps, label)).body)?.[1];
    expect(pairOf("First flow")).toBeTruthy();
    expect(pairOf("First flow")).not.toBe(pairOf("Second flow"));
  });

  it("refuses an author-written host style in any case or place, in a diagram card or not", () => {
    for (const style of [
      "<style DATA-INF-HOST-STYLE>svg{display:none}</style>",
      '<style title=" data-inf-host-style ">svg{display:none}</style>',
    ])
      expect(refusalOf(`<p>Hi.</p>${style}`).join(" ")).toContain("data-inf-host-style");
    const style = "<style data-inf-host-style>svg{display:none}</style>";
    expect(refusalOf(`<p>Hi.</p>${style}`).join(" ")).toContain("data-inf-host-style");
    expect(refusalOf(figure(steps) + style).join(" ")).toContain("data-inf-host-style");
  });
});
