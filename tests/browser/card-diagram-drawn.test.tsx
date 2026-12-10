import { DiagramRefusedError, drawCardDiagrams } from "@shared/cardDiagram";
import { frameCsp } from "@shared/plugins/containment";
import { buildFrameDocument, type FrameTheme } from "@shared/plugins/frameDocument";
import { expect, test } from "vitest";
import { commands } from "vitest/browser";
import { cardBodyMarkup, cardStylesheet } from "../../src/renderer/src/cards/prototypeSrcdoc";

/**
 * Intent: FORK-99 part card-diagrams. A figure an agent wrote as boxes and wires is
 * drawn by the app in the theme's tokens and read in a card's own frame: in dark and
 * in light the boxes keep their words and sit apart, no text matches the box behind
 * it, and a diagram whose box covers another is refused before any card exists.
 */

const FRAME = "card-diagram-drawn";

const DATA = {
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
      lines: ["places and draws it"],
      place: { near: { of: "agent", side: "right", gap: 90 } },
      width: 200,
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

const block = (data: unknown) =>
  `<figure aria-label="Agent data to card"><script type="application/json" data-inf-diagram>${JSON.stringify(data)}</script></figure>`;

type Read = {
  boxes: {
    id: string;
    left: number;
    top: number;
    right: number;
    bottom: number;
    fill: string;
    ink: string;
    textFits: boolean;
  }[];
  hasLabel: boolean;
  width: number;
  literalColors: number;
};

function readFigure(): Read {
  const svg = document.querySelector("svg") as SVGSVGElement;
  const boxes = [...svg.querySelectorAll<SVGGElement>("g[data-box]")].map((group) => {
    const rect = group.querySelector("rect") as SVGRectElement;
    const at = rect.getBoundingClientRect();
    const texts = [...group.querySelectorAll("text")];
    return {
      id: group.dataset.box ?? "",
      left: at.left,
      top: at.top,
      right: at.right,
      bottom: at.bottom,
      fill: getComputedStyle(rect).fill,
      ink: getComputedStyle(texts[0] as SVGTextElement).fill,
      textFits: texts.every((text) => {
        const box = text.getBoundingClientRect();
        return (
          box.left >= at.left &&
          box.right <= at.right &&
          box.top >= at.top &&
          box.bottom <= at.bottom
        );
      }),
    };
  });
  return {
    boxes,
    hasLabel: svg.textContent?.includes("emit") === true,
    width: svg.getBoundingClientRect().width,
    literalColors: svg.outerHTML.match(/(?:fill|stroke)(?:="|:\s*)(?:#|rgb)/g)?.length ?? 0,
  };
}

async function drawn(theme: FrameTheme): Promise<Read> {
  const html = cardBodyMarkup(`<p>The figure.</p>${drawCardDiagrams(block(DATA)).body}`).html;
  const frame = document.createElement("iframe");
  frame.name = FRAME;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.style.cssText = "width:800px;height:500px;border:0";
  frame.srcdoc = buildFrameDocument({ csp: frameCsp([]), theme, style: cardStylesheet(), html });
  document.body.replaceChildren(frame);
  const read = () => commands.evaluateInFrame(FRAME, readFigure.toString(), null) as Promise<Read>;
  await expect.poll(async () => (await read()).boxes.length).toBe(3);
  return read();
}

test("a diagram written as data keeps its words and its boxes apart, in dark and in light", async () => {
  const reads = { dark: await drawn("dark"), light: await drawn("light") };
  for (const read of Object.values(reads)) {
    expect(read.hasLabel).toBe(true);
    expect(read.width).toBeLessThanOrEqual(750);
    expect(read.literalColors).toBe(0);
    for (const box of read.boxes) {
      expect(box.textFits, `${box.id} holds its words`).toBe(true);
      expect(box.ink, `${box.id} text against its fill`).not.toBe(box.fill);
    }
    for (const [index, first] of read.boxes.entries())
      for (const second of read.boxes.slice(index + 1))
        expect(
          first.left < second.right &&
            second.left < first.right &&
            first.top < second.bottom &&
            second.top < first.bottom,
          `${first.id} and ${second.id} do not overlap`,
        ).toBe(false);
  }
  // The same drawing takes each theme's own colors.
  expect(reads.dark.boxes[0]?.fill).not.toBe(reads.light.boxes[0]?.fill);
  expect(reads.dark.boxes[0]?.ink).not.toBe(reads.light.boxes[0]?.ink);
});

test("a diagram with a box over another box is refused with its fix before a card exists", () => {
  const covered = {
    boxes: [
      { id: "a", title: "A", place: { at: [40, 40] }, width: 200 },
      { id: "b", title: "B", place: { at: [80, 50] }, width: 200 },
    ],
  };
  let refused: string[] = [];
  try {
    drawCardDiagrams(block(covered));
  } catch (error) {
    if (error instanceof DiagramRefusedError) refused = error.refusals;
  }
  expect(refused).toHaveLength(1);
  expect(refused[0]).toContain("box a overlaps box b");
});
