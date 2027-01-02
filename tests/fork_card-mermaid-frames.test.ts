import { type Browser, type BrowserType, chromium, webkit } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drawMermaid } from "../src/core/pi/fork_cardMermaid";
import { frameStylesheet } from "../src/renderer/src/plugins/frames/frameStylesheet";
import { FRAME_CSP } from "../src/shared/plugins/containment";
import { buildFrameDocument } from "../src/shared/plugins/frameDocument";
import { ENGINE_INSTALL_BUDGET, installEngines } from "./helpers/playwrightEngines";

// The captain's ask of January 2027: cards draw Mermaid graphs, and a graph reads as the rest of
// the card does. Each is drawn in the real frame with its real stylesheet, in both engines a card
// is read in (Chromium on a desktop, WebKit on an iPhone) and both themes: the words sit inside
// their boxes, stand out from them and are never under 11 px.

const WIDE = `flowchart LR
  mic[Mic] --> sound[Sound model] --> match[Deterministic matcher]:::ok
  match -->|a phrase| act[Deterministic actions] --> au[aucommand]:::warn
  match --> agent(Agent):::lit
  agent <--> brain[(Brain)]
  own[Its own light fill] --> agent
  style own fill:#e1f5fe`;
const STATES =
  "stateDiagram-v2\n  [*] --> Idle\n  Idle --> Running: start\n  Running --> [*]: done";

/** Graphs that shrink most in a narrow column: side by side, across, and in Mermaid's small type. */
const NARROWED = [
  `flowchart TD\n${["Sound model", "Noise model", "Text to speech", "Deterministic matcher"].map((box, at) => `  in[In] --> b${at}[${box}]`).join("\n")}`,
  "flowchart TD\n  in[In] --> a[Sound model]\n  in --> b[Noise model]\n  in --> c[Text to speech]",
  "sequenceDiagram\n  You->>First mate: Ask\n  First mate->>Crewmate: Start\n  Crewmate->>GitHub: Push",
  `gitGraph\n${Array.from({ length: 8 }, (_, at) => `  commit id: "step ${at}"`).join("\n")}`,
  'gitGraph\n  commit id: "a"\n  branch feature\n  commit id: "b"\n  commit id: "c"\n  checkout main\n  merge feature',
  "gantt\n  dateFormat YYYY-MM-DD\n  section Build\n  Drawer :a, 2027-01-01, 3d\n  Guide :after a, 2d",
];

const ENGINES: [string, BrowserType][] = [
  ["chromium", chromium],
  ["webkit", webkit],
];

/** Each shown node's fill and ink as sRGB channels over the card's surface, whether its words fit it, and the smallest type drawn. */
function readGraphs() {
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!canvas) throw new Error("no canvas");
  const over = (...colors: string[]) => {
    for (const color of [getComputedStyle(document.body).getPropertyValue("--bg-2"), ...colors]) {
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
    }
    return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).map((channel) => {
      const part = channel / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
  };
  const light = ([red = 0, green = 0, blue = 0]: number[]) =>
    0.2126 * red + 0.7152 * green + 0.0722 * blue;
  const shown = [...document.querySelectorAll("svg")].filter(
    (svg) => svg.getBoundingClientRect().width > 0,
  );
  return {
    drawings: shown.map((svg) => svg.getAttribute("data-inf-drawing")),
    wider: shown.some((svg) => svg.getBoundingClientRect().right > innerWidth),
    type: Math.min(
      ...shown.flatMap((svg) =>
        [...svg.querySelectorAll("text")].map(
          (text) =>
            (Number.parseFloat(getComputedStyle(text).fontSize) *
              svg.getBoundingClientRect().width) /
            svg.viewBox.baseVal.width,
        ),
      ),
    ),
    nodes: shown.flatMap((svg) =>
      [...svg.querySelectorAll("g.node")].flatMap((node) => {
        const words = node.querySelector("text");
        const shape = node.querySelector("rect,path,circle,polygon");
        if (!words || !shape) return [];
        const fill = getComputedStyle(shape).fill;
        const [back, ink] = [light(over(fill)), light(over(fill, getComputedStyle(words).fill))];
        const [inner, outer] = [words.getBoundingClientRect(), shape.getBoundingClientRect()];
        return [
          {
            words: words.textContent ?? "",
            contrast: (Math.max(back, ink) + 0.05) / (Math.min(back, ink) + 0.05),
            fits: inner.left >= outer.left && inner.right <= outer.right,
          },
        ];
      }),
    ),
  };
}

beforeAll(() => installEngines(ENGINES.map(([, engine]) => engine)), ENGINE_INSTALL_BUDGET);

describe.each(ENGINES)("a card's Mermaid graphs in %s", (_name, engine) => {
  let browser: Browser;
  let html: string;
  beforeAll(async () => {
    browser = await engine.launch();
    html = await drawMermaid(
      `<pre class="mermaid">${WIDE}</pre><pre class="mermaid">${STATES}</pre>`,
    );
  });
  afterAll(async () => {
    // A launch that failed leaves no browser, and its own error is the one to read.
    await browser?.close();
  });

  it.each([
    ["dark", 750, "wide"],
    ["light", 750, "wide"],
    ["dark", 320, "tall"],
    ["light", 320, "tall"],
  ] as const)(
    "read in a %s card column %i px wide, the wide one %s",
    { timeout: 30_000 },
    async (theme, width, drawing) => {
      // The frame's body keeps 4 px of padding each side.
      const page = await browser.newPage({ viewport: { width: width + 8, height: 900 } });
      page.setDefaultTimeout(6000);
      try {
        await page.setContent(
          buildFrameDocument({ csp: FRAME_CSP, theme, style: frameStylesheet(), html }),
          { waitUntil: "domcontentloaded" },
        );
        const read = await page.evaluate(readGraphs);
        expect(read.drawings).toEqual([drawing, null]);
        expect(read.wider).toBe(false);
        expect(read.type).toBeGreaterThanOrEqual(11);
        expect(read.nodes.length).toBe(10);
        for (const node of read.nodes) {
          expect(node.fits, `"${node.words}" inside its box`).toBe(true);
          expect(node.contrast, `"${node.words}" against its box`).toBeGreaterThanOrEqual(4.5);
        }
      } finally {
        await page.close();
      }
    },
  );

  it("keep every word at 11 px or more in a column of any width from a phone's to a window's", {
    timeout: 30_000,
  }, async () => {
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    try {
      for (const text of NARROWED) {
        const graph = await drawMermaid(`<pre class="mermaid">${text}</pre>`);
        await page.setContent(
          buildFrameDocument({
            csp: FRAME_CSP,
            theme: "dark",
            style: frameStylesheet(),
            html: graph,
          }),
          { waitUntil: "domcontentloaded" },
        );
        for (let width = 320; width <= 750; width += 10) {
          await page.setViewportSize({ width: width + 8, height: 900 });
          const { type } = await page.evaluate(readGraphs);
          expect(type, `${text.slice(0, 40)} at ${width} px`).toBeGreaterThanOrEqual(10.99);
        }
      }
    } finally {
      await page.close();
    }
  });
});
