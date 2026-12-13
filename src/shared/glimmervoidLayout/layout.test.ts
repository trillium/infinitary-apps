// Intent: FORK-99 part glimmervoid-layout-core - boxes placed at a point, near
// another box, aside, or in a band of steps; frames; text budgeted in a mono
// face; frame edges as obstacles for wires and wire labels; and the warnings
// (box overlaps box, box covers a frame title, title cut, wire runs through a
// box, wires cross or overlap, no clear route, too many bends, crowded side,
// label without a clear spot). Diagrams here are the kind an agent draws on a
// card: a pipeline, a hand-off between two parts, a plan with dependencies.
import { describe, expect, it } from "vitest";
import type {
  DiagramBox,
  DiagramLayout,
  LaidOutBox,
  LaidOutFrame,
  LaidOutWire,
  Rect,
} from "./index.ts";
import { DiagramInputError, layoutDiagram } from "./index.ts";
import { lineWidthOf } from "./textBudget.ts";

const at = (x: number, y: number) => ({ at: { x, y } });

function boxNamed(layout: DiagramLayout, id: string): LaidOutBox {
  const box = layout.boxes.find((candidate) => candidate.id === id);
  if (!box) throw new Error(`no box ${id}`);
  return box;
}

function frameNamed(layout: DiagramLayout, id: string): LaidOutFrame {
  const frame = layout.frames.find((candidate) => candidate.id === id);
  if (!frame) throw new Error(`no frame ${id}`);
  return frame;
}

function wireNamed(layout: DiagramLayout, id: string): LaidOutWire {
  const wire = layout.wires.find((candidate) => candidate.id === id);
  if (!wire) throw new Error(`no wire ${id}`);
  return wire;
}

function pointsOfPath(path: string): { x: number; y: number }[] {
  return [...path.matchAll(/[ML] (-?[\d.]+) (-?[\d.]+)/g)].map((match) => ({
    x: Number(match[1]),
    y: Number(match[2]),
  }));
}

function overlaps(first: Rect, second: Rect): boolean {
  return (
    first.x < second.x + second.width &&
    second.x < first.x + first.width &&
    first.y < second.y + second.height &&
    second.y < first.y + first.height
  );
}

function edgesOf(frame: Rect): Rect[] {
  return [
    { x: frame.x - 3, y: frame.y - 3, width: frame.width + 6, height: 6 },
    { x: frame.x - 3, y: frame.y + frame.height - 3, width: frame.width + 6, height: 6 },
    { x: frame.x - 3, y: frame.y - 3, width: 6, height: frame.height + 6 },
    { x: frame.x + frame.width - 3, y: frame.y - 3, width: 6, height: frame.height + 6 },
  ];
}

describe("placing a box at a point", () => {
  it("keeps the point and sizes the box from its text", () => {
    const layout = layoutDiagram({
      boxes: [
        {
          id: "agent",
          title: "Agent writes data",
          lines: ["boxes, frames, wires"],
          place: at(40, 60),
        },
      ],
    });
    const agent = boxNamed(layout, "agent");
    expect({ x: agent.x, y: agent.y, width: agent.width }).toEqual({ x: 40, y: 60, width: 220 });
    // 12 padding + 20 for one title line + 18 for one body line + 12 padding
    expect(agent.height).toBe(62);
    expect(layout.warnings).toEqual([]);
  });

  it("makes a box as tall as its height asks when that is more than its text needs", () => {
    const layout = layoutDiagram({
      boxes: [{ id: "store", title: "Store", height: 120, place: at(40, 40) }],
    });
    expect(boxNamed(layout, "store").height).toBe(120);
    expect(boxNamed(layout, "store").headerHeight).toBe(44);
  });
});

describe("placing a box near another", () => {
  const agent: DiagramBox = {
    id: "agent",
    title: "Agent writes data",
    lines: ["boxes, frames, wires"],
    place: at(40, 60),
  };
  const nearAgent = (side: "left" | "right" | "top" | "bottom", gap?: number): DiagramBox => ({
    id: "app",
    title: "App lays it out",
    place: { near: { of: "agent", side, ...(gap === undefined ? {} : { gap }) } },
  });

  it("puts it to the right with the default gap of 60, centred on the other box", () => {
    const app = boxNamed(layoutDiagram({ boxes: [agent, nearAgent("right")] }), "app");
    // x: 40 + 220 + 60. y: the agent's centre 60 + 31 minus half the app's 44.
    expect({ x: app.x, y: app.y }).toEqual({ x: 320, y: 69 });
  });

  it("puts it to the left, above or below at the gap it is given", () => {
    const place = (side: "left" | "top" | "bottom", gap: number) => {
      const app = boxNamed(layoutDiagram({ boxes: [agent, nearAgent(side, gap)] }), "app");
      return { x: app.x, y: app.y };
    };
    expect(place("left", 100)).toEqual({ x: 40 - 220 - 100, y: 69 });
    expect(place("bottom", 30)).toEqual({ x: 40, y: 60 + 62 + 30 });
    expect(place("top", 30)).toEqual({ x: 40, y: 60 - 44 - 30 });
  });

  it("follows a chain, so a box near a box that is itself near another lands after it", () => {
    const layout = layoutDiagram({
      boxes: [
        { id: "card", title: "Card shows SVG", place: { near: { of: "app", side: "right" } } },
        { id: "app", title: "App lays it out", place: { near: { of: "agent", side: "right" } } },
        agent,
      ],
    });
    expect(boxNamed(layout, "card").x).toBe(320 + 220 + 60);
  });

  it("refuses a box placed near itself in a circle, and one near a box that is not there", () => {
    const circle: DiagramBox[] = [
      { id: "one", title: "One", place: { near: { of: "two", side: "right" } } },
      { id: "two", title: "Two", place: { near: { of: "one", side: "right" } } },
    ];
    expect(() => layoutDiagram({ boxes: circle })).toThrow(DiagramInputError);
    expect(() =>
      layoutDiagram({
        boxes: [{ id: "one", title: "One", place: { near: { of: "ghost", side: "left" } } }],
      }),
    ).toThrow("is placed near ghost, which is not a box");
  });
});

describe("placing boxes aside", () => {
  it("stacks them in order in a column 90 right of everything placed, 30 apart", () => {
    const layout = layoutDiagram({
      boxes: [
        { id: "second", title: "Second note", order: 2, place: "aside" },
        { id: "first", title: "First note", order: 1, place: "aside" },
        { id: "left", title: "Left", place: at(40, 40) },
        { id: "right", title: "Right", place: at(300, 40) },
      ],
    });
    // The rightmost placed edge is 300 + 220 = 520.
    expect({ x: boxNamed(layout, "first").x, y: boxNamed(layout, "first").y }).toEqual({
      x: 610,
      y: 40,
    });
    expect({ x: boxNamed(layout, "second").x, y: boxNamed(layout, "second").y }).toEqual({
      x: 610,
      y: 40 + 44 + 30,
    });
  });

  it("stacks boxes with no order in the order they were written, not by id", () => {
    const layout = layoutDiagram({
      boxes: [
        { id: "zebra", title: "Zebra", place: "aside" },
        { id: "apple", title: "Apple", place: "aside" },
      ],
    });
    expect(boxNamed(layout, "zebra").y).toBe(40);
    expect(boxNamed(layout, "apple").y).toBe(40 + 44 + 30);
  });

  it("places a box near an aside box beside it", () => {
    const layout = layoutDiagram({
      boxes: [
        { id: "main", title: "Main", place: at(40, 40) },
        { id: "remark", title: "Remark", place: "aside" },
        { id: "reply", title: "Reply", place: { near: { of: "remark", side: "bottom", gap: 30 } } },
      ],
    });
    const remark = boxNamed(layout, "remark");
    expect({ x: boxNamed(layout, "reply").x, y: boxNamed(layout, "reply").y }).toEqual({
      x: remark.x,
      y: remark.y + remark.height + 30,
    });
  });

  it("starts at the margin when there is nothing else", () => {
    const layout = layoutDiagram({ boxes: [{ id: "only", title: "Only note", place: "aside" }] });
    expect({ x: boxNamed(layout, "only").x, y: boxNamed(layout, "only").y }).toEqual({
      x: 40,
      y: 40,
    });
  });
});

describe("placing steps in a band by dependency level", () => {
  const steps: DiagramBox[] = ["A", "B", "C", "D"].map((id) => ({
    id,
    title: `Step ${id}`,
    place: "plan" as const,
  }));
  const wires = [
    { id: "ab", from: "A", to: "B" },
    { id: "ac", from: "A", to: "C" },
    { id: "bd", from: "B", to: "D" },
    { id: "cd", from: "C", to: "D" },
  ];

  it("puts each level in its own column, a step after the steps it follows, labelled by level and row", () => {
    const layout = layoutDiagram({ boxes: steps, wires });
    const places = Object.fromEntries(
      layout.boxes.map((box) => [box.id, { x: box.x, y: box.y, label: box.stepLabel }]),
    );
    // Columns start at the margin 40 and step by a 220 box plus a 90 gap; a
    // step is 62 tall (a step header of 18 beside the usual padding and a
    // title line) and rows are 30 apart, below a 30 band title.
    expect(places).toEqual({
      A: { x: 40, y: 70, label: "1" },
      B: { x: 350, y: 70, label: "2a" },
      C: { x: 350, y: 162, label: "2b" },
      D: { x: 660, y: 70, label: "3" },
    });
  });

  it("moves a box placed at a point below the band, and starts the aside column there", () => {
    const layout = layoutDiagram({
      boxes: [
        ...steps,
        { id: "note", title: "Note", place: at(40, 40) },
        { id: "later", title: "Later", place: "aside" },
      ],
      wires,
    });
    // The band ends at 162 + 62, plus a 40 gap: 264. A point's y is moved down by that less the 40 margin.
    expect(boxNamed(layout, "note").y).toBe(40 + (264 - 40));
    expect(boxNamed(layout, "later").y).toBe(264);
  });

  it("leaves a box with no steps around it where its point says", () => {
    const layout = layoutDiagram({ boxes: [{ id: "note", title: "Note", place: at(40, 40) }] });
    expect(boxNamed(layout, "note").y).toBe(40);
  });
});

describe("frames", () => {
  const boxes: DiagramBox[] = [
    { id: "agent", title: "Agent writes data", place: at(40, 60) },
    {
      id: "app",
      title: "App lays it out",
      place: { near: { of: "agent", side: "right", gap: 160 } },
    },
    {
      id: "card",
      title: "Card shows SVG",
      place: { near: { of: "app", side: "right", gap: 160 } },
    },
  ];

  it("surrounds the boxes it contains with 18 of padding and a 26 title strip above", () => {
    const layout = layoutDiagram({
      boxes,
      frames: [{ id: "host", title: "Host", contains: ["app", "card"] }],
    });
    const app = boxNamed(layout, "app");
    const card = boxNamed(layout, "card");
    const frame = frameNamed(layout, "host");
    expect(frame.x).toBe(app.x - 18);
    expect(frame.y).toBe(Math.min(app.y, card.y) - 18 - 26);
    expect(frame.width).toBe(card.x + card.width - app.x + 36);
    expect(frame.titleObstacle).toEqual({ x: frame.x, y: frame.y, width: frame.width, height: 26 });
  });

  it("grows to hold a wire that leaves a contained box and comes back to another", () => {
    const layout = layoutDiagram({
      boxes: [
        { id: "left", title: "Left", place: at(40, 60) },
        { id: "right", title: "Right", place: at(400, 60) },
      ],
      frames: [{ id: "pair", title: "Pair", contains: ["left", "right"] }],
      wires: [{ id: "loop", from: "left", to: "right", fromSide: "bottom", toSide: "bottom" }],
    });
    const lowestPoint = Math.max(
      ...pointsOfPath(wireNamed(layout, "loop").path).map((point) => point.y),
    );
    const frame = frameNamed(layout, "pair");
    expect(lowestPoint).toBeGreaterThan(
      boxNamed(layout, "left").y + boxNamed(layout, "left").height,
    );
    expect(frame.y + frame.height).toBe(lowestPoint + 18);
  });

  it("keeps a wire label off a frame edge when the midpoint of its wire would sit on the edge", () => {
    const layout = layoutDiagram({
      boxes: [
        { id: "agent", title: "Agent", place: at(40, 60) },
        { id: "app", title: "App", place: { near: { of: "agent", side: "right", gap: 80 } } },
        { id: "card", title: "Card", place: { near: { of: "app", side: "right", gap: 160 } } },
      ],
      frames: [{ id: "host", title: "Host", contains: ["app", "card"] }],
      wires: [
        { id: "hand-off", from: "agent", to: "app", label: "figure" },
        { id: "draw", from: "app", to: "card", label: "svg" },
      ],
    });
    expect(layout.warnings).toEqual([]);
    const frame = frameNamed(layout, "host");
    for (const wire of layout.wires) {
      const label = wire.label ?? "";
      const bounds = {
        x: wire.labelAt.x - lineWidthOf(label) / 2,
        y: wire.labelAt.y - 10,
        width: lineWidthOf(label),
        height: 13,
      };
      for (const edge of edgesOf(frame))
        expect(overlaps(bounds, edge), `label of ${wire.id} on a frame edge`).toBe(false);
    }
  });

  it("warns when the only room for a label is on the frame edge, as the gap is too narrow", () => {
    const layout = layoutDiagram({
      boxes: [
        {
          id: "agent",
          title: "Agent writes data",
          lines: ["boxes, frames, wires"],
          place: at(40, 60),
        },
        { id: "app", title: "App lays it out", place: { near: { of: "agent", side: "right" } } },
      ],
      frames: [{ id: "host", title: "Host", contains: ["app"] }],
      wires: [{ id: "a", from: "agent", to: "app", label: "figure" }],
    });
    expect(layout.warnings).toEqual(['wire a label "figure" has no clear spot']);
  });

  it("keeps a wire off a frame's edge instead of riding along it", () => {
    // A wire leaving the source at y 122 would run along the frame's bottom edge, 60 + 44 + 18, before it drops to the lower sink; the router jogs down at once instead.
    const layout = layoutDiagram({
      boxes: [
        { id: "source", title: "Source", place: at(40, 100) },
        { id: "inner", title: "Inner", place: at(300, 60) },
        { id: "sink", title: "Sink", place: at(560, 120) },
      ],
      frames: [{ id: "pen", title: "Pen", contains: ["inner"] }],
      wires: [{ id: "through", from: "source", to: "sink" }],
    });
    const frame = frameNamed(layout, "pen");
    const points = pointsOfPath(wireNamed(layout, "through").path);
    for (let index = 0; index + 1 < points.length; index += 1) {
      const from = points[index];
      const to = points[index + 1];
      if (!from || !to) continue;
      const segment = {
        x: Math.min(from.x, to.x),
        y: Math.min(from.y, to.y),
        width: Math.abs(from.x - to.x),
        height: Math.abs(from.y - to.y),
      };
      for (const edge of edgesOf(frame)) {
        const ridingAlong =
          overlaps(segment, edge) && (edge.width === 6 ? segment.height > 6 : segment.width > 6);
        expect(ridingAlong, `segment ${index} of the wire runs along a frame edge`).toBe(false);
      }
    }
  });
});

describe("text in boxes", () => {
  it("wraps a title at 23 cells and body lines at 26 inside a 220 wide box", () => {
    const layout = layoutDiagram({
      boxes: [
        {
          id: "a",
          title: "Agent writes data and the app draws it",
          lines: ["alpha beta gamma delta epsilon zeta"],
          place: at(40, 40),
        },
      ],
    });
    const box = boxNamed(layout, "a");
    expect(box.titleLines).toEqual(["Agent writes data and", "the app draws it"]);
    expect(box.bodyLines).toEqual(["alpha beta gamma delta", "epsilon zeta"]);
  });

  it("counts an East Asian wide character as two cells when it wraps", () => {
    const layout = layoutDiagram({
      boxes: [{ id: "a", title: "写入数据写入数据写入数据", place: at(40, 40) }],
    });
    // 12 wide characters are 24 cells; 23 fit, so 11 characters (22 cells) fill a line.
    expect(boxNamed(layout, "a").titleLines).toEqual(["写入数据写入数据写入数", "据"]);
  });

  it("breaks a long path at a slash in the back half of the line instead of mid-word", () => {
    const layout = layoutDiagram({
      boxes: [
        {
          id: "a",
          title: "cards",
          lines: ["shared/glimmervoidLayout/layout.ts"],
          place: at(40, 40),
        },
      ],
    });
    expect(boxNamed(layout, "a").bodyLines).toEqual(["shared/glimmervoidLayout/", "layout.ts"]);
    expect(layout.warnings).toEqual([]);
  });

  it("measures a wire label at 7.5px a cell, so eight cells need 60 of a 56 wide gap that 6.6px would hold", () => {
    const labelled = (label: string) =>
      layoutDiagram({
        boxes: [
          { id: "a", title: "A", place: at(40, 40) },
          { id: "b", title: "B", place: { near: { of: "a", side: "right", gap: 56 } } },
        ],
        wires: [{ id: "w", from: "a", to: "b", label }],
      }).warnings;
    // "write-up" is 8 cells: 60px here, 53px at 6.6px a character.
    expect(labelled("write-up")).toEqual(['wire w label "write-up" has no clear spot']);
    // Four wide characters are also 8 cells, where four Latin letters are 4.
    expect(labelled("写入写入")).toEqual(['wire w label "写入写入" has no clear spot']);
    expect(labelled("abcd")).toEqual([]);
  });
});

describe("warnings", () => {
  it("says a box overlaps a box", () => {
    const layout = layoutDiagram({
      boxes: [
        { id: "a", title: "A", place: at(40, 40) },
        { id: "b", title: "B", place: at(200, 60) },
      ],
    });
    expect(layout.warnings).toEqual(["box a overlaps box b"]);
  });

  it("types each fault and keeps every warning past the twenty its list shows", () => {
    const count = 8;
    const boxes = [
      ...Array.from({ length: count }, (_, index) => ({
        id: `l${index}`,
        title: `L${index}`,
        width: 120,
        place: at(40, 40 + index * 60),
      })),
      ...Array.from({ length: count }, (_, index) => ({
        id: `r${index}`,
        title: `R${index}`,
        width: 120,
        place: at(400, 40 + index * 60),
      })),
      { id: "stray", title: "Stray", width: 120, place: at(450, 60) },
    ];
    const layout = layoutDiagram({
      boxes,
      wires: Array.from({ length: count }, (_, index) => ({
        id: `w${index}`,
        from: `l${index}`,
        to: `r${count - 1 - index}`,
        fromSide: "right" as const,
        toSide: "left" as const,
      })),
    });
    expect(layout.warnings.at(-1)).toMatch(/^and \d+ more$/);
    expect(layout.warnings.some((text) => text.includes("overlaps box"))).toBe(false);
    const overlap = layout.allWarnings.find((warning) => warning.fault === "box-overlap");
    expect(overlap?.elementIds.toSorted()).toEqual(["r0", "stray"]);
    expect(layout.allWarnings.length).toBeGreaterThan(20);
  });

  it("says a box covers the title of a frame it is not in", () => {
    const layout = layoutDiagram({
      boxes: [
        { id: "inside", title: "Inside", place: at(40, 200) },
        { id: "stray", title: "Stray", place: at(40, 150) },
      ],
      frames: [{ id: "pen", title: "Pen", contains: ["inside"] }],
    });
    expect(layout.warnings).toEqual(["box stray covers the title of frame pen"]);
  });

  it("says a title is cut mid-word and the width that would hold it", () => {
    const layout = layoutDiagram({
      boxes: [{ id: "long", title: "Supercalifragilisticexpialidocious", place: at(40, 40) }],
    });
    // 34 cells of 8.4px need 285.6 plus 24 of padding; widths go up in 20s from 240.
    expect(layout.warnings).toEqual(["box long title is cut mid-word at width 220; set width 320"]);
  });

  it("says a wire runs through a box when the only way in passes through its neighbours", () => {
    const grid = [0, 1, 2].flatMap((row) =>
      [0, 1, 2].map(
        (column): DiagramBox => ({
          id: `g${row}${column}`,
          title: `G${row}${column}`,
          width: 160,
          place: at(40 + column * 170, 40 + row * 54),
        }),
      ),
    );
    const layout = layoutDiagram({
      boxes: [...grid, { id: "out", title: "Out", place: at(700, 40) }],
      wires: [{ id: "in", from: "out", to: "g11" }],
    });
    expect(layout.warnings).toContain("wire in runs through box g12");
  });

  it("says wires cross", () => {
    const layout = layoutDiagram({
      boxes: [
        { id: "a", title: "A", place: at(40, 40) },
        { id: "b", title: "B", place: at(40, 200) },
        { id: "c", title: "C", place: at(400, 40) },
        { id: "d", title: "D", place: at(400, 200) },
      ],
      wires: [
        { id: "ad", from: "a", to: "d" },
        { id: "bc", from: "b", to: "c" },
      ],
    });
    expect(layout.warnings).toEqual(["wire ad crosses wire bc"]);
  });

  it("says wires overlap when two dependencies share a lane between rows", () => {
    const grid = Array.from(
      { length: 9 },
      (_, index): DiagramBox => ({
        id: `b${index}`,
        title: `Box ${index}`,
        place: at(40 + (index % 3) * 320, 40 + Math.floor(index / 3) * 140),
      }),
    );
    const layout = layoutDiagram({
      boxes: grid,
      wires: [
        { id: "w0", from: "b8", to: "b0", dashed: true, tone: "fail" },
        { id: "w1", from: "b6", to: "b4", dashed: true },
        { id: "w2", from: "b6", to: "b4", tone: "fail" },
        { id: "w3", from: "b3", to: "b1" },
      ],
    });
    // w1 and w3 both turn at x 310, over y 195 to 202.
    expect(layout.warnings).toContain("wire w1 overlaps wire w3");
  });

  it("says a wire found no clear route when boxes are piled on each other", () => {
    const boxes: DiagramBox[] = [
      { id: "b0", title: "Box 0", width: 220, height: 64, place: at(80, 60) },
      { id: "b1", title: "Box 1", width: 340, height: 144, place: at(100, 60) },
      { id: "b2", title: "Box 2", width: 200, height: 164, place: at(100, 100) },
      { id: "b3", title: "Box 3", width: 340, height: 104, place: at(100, 20) },
      { id: "b4", title: "Box 4", width: 240, height: 144, place: at(140, 140) },
    ];
    const layout = layoutDiagram({
      boxes,
      wires: [{ id: "w", from: "b0", to: "b1", fromSide: "left", toSide: "left" }],
    });
    expect(layout.warnings).toContain(
      "wire w found no clear route, so it is drawn as a straight dog-leg",
    );
  });

  it("says a wire bends too many times when it has to wind through a maze", () => {
    const bars = [0, 1, 2, 3, 4].map(
      (index): DiagramBox => ({
        id: `bar${index}`,
        title: `Bar ${index}`,
        width: 300,
        height: 44,
        place: at(index % 2 === 0 ? 210 : 330, 100 + index * 80),
      }),
    );
    const layout = layoutDiagram({
      boxes: [
        { id: "left", title: "Left", width: 160, height: 560, place: at(40, 40) },
        { id: "right", title: "Right", width: 160, height: 560, place: at(640, 40) },
        ...bars,
        { id: "start", title: "Start", width: 160, place: at(300, 40) },
        { id: "end", title: "End", width: 160, place: at(300, 540) },
      ],
      wires: [{ id: "ab", from: "start", to: "end", fromSide: "bottom", toSide: "top" }],
    });
    const bends = Number(/wire ab bends (\d+) times/.exec(layout.warnings.join("\n"))?.[1]);
    // Each bar costs two bends, and the router allows six.
    expect(bends).toBeGreaterThan(6);
  });

  it("says a side is crowded when more wires of different looks land on it than it has room for", () => {
    const sources = [0, 1, 2, 3].map(
      (index): DiagramBox => ({
        id: `s${index}`,
        title: `Source ${index}`,
        place: at(40, 40 + index * 70),
      }),
    );
    const layout = layoutDiagram({
      boxes: [{ id: "t", title: "Target", place: at(400, 100) }, ...sources],
      wires: sources.map((source, index) => ({
        id: `w${index}`,
        from: source.id,
        to: "t",
        toSide: "left" as const,
        dashed: index % 2 === 1,
        tone: index >= 2 ? ("fail" as const) : ("plain" as const),
      })),
    });
    // A 44 tall box has room for three ports on a side.
    expect(layout.warnings).toEqual(["box t has 4 wires on its left side, more than fit"]);
  });

  it("says a label has no clear spot when the gap is too narrow for it", () => {
    const layout = layoutDiagram({
      boxes: [
        { id: "a", title: "A", place: at(40, 40) },
        { id: "b", title: "B", place: { near: { of: "a", side: "right", gap: 30 } } },
      ],
      wires: [{ id: "w", from: "a", to: "b", label: "a label far too long for this gap" }],
    });
    expect(layout.warnings).toEqual([
      'wire w label "a label far too long for this gap" has no clear spot',
    ]);
  });

  it("lists the first 19 warnings and counts the rest", () => {
    const pile = Array.from(
      { length: 12 },
      (_, index): DiagramBox => ({
        id: `b${String(index).padStart(2, "0")}`,
        title: "Pile",
        place: at(40, 40),
      }),
    );
    const layout = layoutDiagram({ boxes: pile });
    // 12 boxes on one spot overlap in 66 pairs.
    expect(layout.warnings).toHaveLength(20);
    expect(layout.warnings.at(-1)).toBe("and 47 more");
  });

  it("is quiet for a clean diagram, and gives the same layout each time", () => {
    const input = {
      boxes: [
        {
          id: "agent",
          title: "Agent writes data",
          lines: ["boxes, frames, wires"],
          place: at(40, 60),
        },
        {
          id: "app",
          title: "App lays it out",
          place: { near: { of: "agent", side: "right" as const, gap: 120 } },
        },
      ],
      wires: [{ id: "a", from: "agent", to: "app", label: "figure" }],
    };
    const first = layoutDiagram(input);
    expect(first.warnings).toEqual([]);
    expect(layoutDiagram(input)).toEqual(first);
  });
});

describe("data that cannot be laid out", () => {
  it("refuses a repeated id, a wire to nothing and a frame around nothing", () => {
    const box = (id: string): DiagramBox => ({ id, title: id, place: at(40, 40) });
    expect(() => layoutDiagram({ boxes: [box("a"), box("a")] })).toThrow("reuses an id");
    expect(() =>
      layoutDiagram({ boxes: [box("a")], wires: [{ id: "w", from: "a", to: "ghost" }] }),
    ).toThrow("wire w ends at ghost, which is not a box");
    expect(() =>
      layoutDiagram({ boxes: [box("a")], frames: [{ id: "f", title: "F", contains: ["ghost"] }] }),
    ).toThrow("frame f contains ghost, which is not a box");
    expect(() =>
      layoutDiagram({ boxes: [box("a")], frames: [{ id: "f", title: "F", contains: [] }] }),
    ).toThrow("frame f contains no boxes");
  });
});

// FORK-116, part tall-step-diagrams: the same steps drawn top to bottom for a narrow card.
describe("layoutDiagram, direction down", () => {
  const step = (id: string, title: string, lines?: string[]): DiagramBox => ({
    id,
    title,
    ...(lines ? { lines } : {}),
    place: "plan",
  });
  const wire = (from: string, to: string, label?: string) => ({
    id: `${from}->${to}`,
    from,
    to,
    ...(label ? { label } : {}),
  });
  // A real five-step flow: write, then lint and test in parallel, then build, then ship.
  const fiveSteps = {
    boxes: [
      step("write", "Write the change", ["edit the files"]),
      step("lint", "Lint", ["biome and types"]),
      step("test", "Test", ["unit files"]),
      step("build", "Build", ["bundle the app"]),
      step("ship", "Ship", ["push the branch"]),
    ],
    wires: [
      wire("write", "lint"),
      wire("write", "test"),
      wire("lint", "build"),
      wire("test", "build"),
      wire("build", "ship"),
    ],
  };
  const widthOf = (layout: DiagramLayout) =>
    Math.max(...layout.boxes.map((box) => box.x + box.width)) -
    Math.min(...layout.boxes.map((box) => box.x));

  it("runs levels down, puts the parallel pair side by side at one height, and stays within 320 units with no warnings", () => {
    const layout = layoutDiagram({ ...fiveSteps, direction: "down" });
    expect(layout.allWarnings).toEqual([]);
    const [write, lint, test, build, ship] = ["write", "lint", "test", "build", "ship"].map((id) =>
      boxNamed(layout, id),
    );
    if (!write || !lint || !test || !build || !ship) throw new Error("missing box");
    expect(lint.y).toBe(test.y);
    expect(lint.height).toBe(test.height);
    expect(lint.x).toBeLessThan(test.x);
    expect(lint.width).toBeGreaterThanOrEqual(120);
    expect(write.y + write.height).toBeLessThan(lint.y);
    expect(lint.y + lint.height).toBeLessThan(build.y);
    expect(build.y + build.height).toBeLessThan(ship.y);
    expect(widthOf(layout)).toBeLessThanOrEqual(296);
    for (const laid of layout.wires)
      for (const point of [laid.start, laid.end, ...laid.bends])
        expect(point.x).toBeLessThanOrEqual(boxNamed(layout, "write").x + 296);
    expect(layout.boxes.map((box) => box.stepLabel)).toEqual(["1", "2a", "2b", "3", "4"]);
  });

  it("stacks a level's steps in order, labelled 2a, 2b, 2c, when each would get under 120 units", () => {
    const layout = layoutDiagram({
      direction: "down",
      boxes: [step("a", "Start"), step("b", "Alpha"), step("c", "Bravo"), step("d", "Charlie")],
      wires: [wire("a", "b"), wire("a", "c"), wire("a", "d")],
    });
    const [b, c, d] = ["b", "c", "d"].map((id) => boxNamed(layout, id));
    if (!b || !c || !d) throw new Error("missing box");
    expect([b.stepLabel, c.stepLabel, d.stepLabel]).toEqual(["2a", "2b", "2c"]);
    expect(new Set([b.x, c.x, d.x]).size).toBe(1);
    expect(b.y + b.height).toBeLessThan(c.y);
    expect(c.y + c.height).toBeLessThan(d.y);
  });

  it("stacks asides below the steps at the left margin", () => {
    const layout = layoutDiagram({
      direction: "down",
      boxes: [
        step("a", "First"),
        step("b", "Second"),
        { id: "n1", title: "A note", place: "aside" },
        { id: "n2", title: "Another note", place: "aside" },
      ],
      wires: [wire("a", "b")],
    });
    const [a, b, n1, n2] = ["a", "b", "n1", "n2"].map((id) => boxNamed(layout, id));
    if (!a || !b || !n1 || !n2) throw new Error("missing box");
    expect(n1.x).toBe(a.x);
    expect(n1.y).toBeGreaterThan(b.y + b.height);
    expect(n2.y).toBeGreaterThan(n1.y + n1.height);
  });

  // FORK-116 review: a wire that goes around a box needs room beside the column, or the drawing passes 320 units.
  it("keeps wires that skip a level, go around stacked steps, or join an aside within the wire lane", () => {
    const layout = layoutDiagram({
      direction: "down",
      boxes: [
        step("a", "Start"),
        step("b", "Alpha"),
        step("c", "Bravo"),
        step("d", "Charlie"),
        step("e", "Finish"),
        { id: "n", title: "A note", place: "aside" },
      ],
      wires: [
        wire("a", "b"),
        wire("a", "c"),
        wire("a", "d"),
        wire("b", "e"),
        wire("c", "e"),
        wire("d", "e"),
        wire("a", "e"),
        wire("a", "n"),
      ],
    });
    const xs = [
      ...layout.boxes.flatMap((box) => [box.x, box.x + box.width]),
      // A routed wire's detour corners are only in its path.
      ...layout.wires.flatMap((laid) =>
        (laid.path.match(/-?\d+(?:\.\d+)?/g) ?? [])
          .map(Number)
          .filter((_, index) => index % 2 === 0),
      ),
    ];
    // Crossings are notes; a box overlap or a wire through a box would carry a fault.
    expect(layout.allWarnings.filter((warning) => warning.fault !== undefined)).toEqual([]);
    expect(Math.max(...xs) - Math.min(...xs) + 24).toBeLessThanOrEqual(320);
  });

  it("leaves the left-to-right layout as it was when no direction is given", () => {
    const across = layoutDiagram(fiveSteps);
    expect(widthOf(across)).toBeGreaterThan(500);
  });
});
