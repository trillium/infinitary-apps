import { type Browser, type BrowserType, chromium, webkit } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { frameStylesheet } from "../src/renderer/src/plugins/frames/frameStylesheet";
import { drawCardDiagrams } from "../src/shared/cardDiagram";
import { FRAME_BRIDGE_VERSION } from "../src/shared/plugins/bridge";
import { FRAME_CSP } from "../src/shared/plugins/containment";
import { buildFrameDocument } from "../src/shared/plugins/frameDocument";
import { ENGINE_INSTALL_BUDGET, installEngines } from "./helpers/playwrightEngines";

// FORK-115, part tall-step-diagrams: a step diagram draws top to bottom in a phone's
// column and left to right in the Mac's usual card, in both engines the phones use
// (Chromium for Android and the desktop, WebKit for iPhone and iPad) and both themes.
// The card is the real frame document with the real frame stylesheet; only the host's
// handshake is stood in for by the `keys` message a card's frame is sent.

const STEPS = {
  boxes: [
    { id: "write", title: "Write", lines: ["edit files"], place: "step", width: 110 },
    { id: "lint", title: "Lint", lines: ["biome"], place: "step", width: 110 },
    { id: "test", title: "Test", lines: ["unit"], place: "step", width: 110 },
    { id: "build", title: "Build", lines: ["bundle"], place: "step", width: 110 },
    { id: "ship", title: "Ship", lines: ["push"], place: "step", width: 110, lit: true },
  ],
  wires: [
    { from: "write", to: "lint" },
    { from: "write", to: "test" },
    { from: "lint", to: "build" },
    { from: "test", to: "build" },
    { from: "build", to: "ship" },
  ],
};

// The scenario's card: a wire that skips a level (write to build) and an aside wired to a step.
const SKIP_AND_ASIDE = {
  boxes: [
    ...STEPS.boxes.map((box) => ({ ...box, width: 70 })),
    { id: "cache", title: "Cache", lines: ["warm"], place: "aside", width: 70 },
  ],
  wires: [...STEPS.wires, { from: "write", to: "build" }, { from: "build", to: "cache" }],
};

const CARDS = [
  ["five steps", STEPS],
  ["a skip-level wire and an aside", SKIP_AND_ASIDE],
] as const;

const bodyOf = (diagram: unknown) =>
  drawCardDiagrams(
    `<figure aria-label="Steps"><script type="application/json" data-inf-diagram>${JSON.stringify(diagram)}</script></figure>`,
  ).body;

// The frame's body keeps 4 px of padding each side, so a card column of `width` is a frame 8 px wider
// (`FRAME_BASE_STYLE`, `padding: var(--space-1)`).
const FRAME_PADDING = 8;

const ENGINES: [string, BrowserType][] = [
  ["chromium", chromium],
  ["webkit", webkit],
];

beforeAll(() => installEngines(ENGINES.map(([, engine]) => engine)), ENGINE_INSTALL_BUDGET);

describe.each(
  ENGINES.flatMap(([name, engine]) =>
    CARDS.map(([card, diagram]) => [card, name, engine, diagram] as const),
  ),
)("a step diagram of %s in %s", (_card, _name, engine, diagram) => {
  const body = bodyOf(diagram);
  let browser: Browser;
  beforeAll(async () => {
    browser = await engine.launch();
  });
  afterAll(async () => {
    // A launch that failed leaves no browser, and its own error is the one to read.
    await browser?.close();
  });

  // A phone's column, an iPad held upright's, and the Mac's usual card.
  it.each([
    ["dark", 330, "tall"],
    ["light", 330, "tall"],
    ["dark", 288, "tall"],
    ["dark", 750, "wide"],
    ["light", 750, "wide"],
  ] as const)(
    "in a %s card column %i px wide draws the %s drawing and a press opens it",
    { timeout: 30_000 },
    async (theme, width, drawing) => {
      const page = await browser.newPage({
        viewport: { width: width + FRAME_PADDING, height: 900 },
      });
      page.setDefaultTimeout(6000);
      try {
        await page.setContent(
          buildFrameDocument({ csp: FRAME_CSP, theme, style: frameStylesheet(), html: body }),
          { waitUntil: "domcontentloaded" },
        );
        await page.evaluate(() => {
          (window as unknown as { heard: unknown[] }).heard = [];
          window.addEventListener("message", (event) => {
            if (event.data?.type === "image")
              (window as unknown as { heard: unknown[] }).heard.push(event.data);
          });
        });
        await page.evaluate(
          (fm) => window.postMessage({ type: "keys", pictures: true, fm }, "*"),
          FRAME_BRIDGE_VERSION,
        );
        const shown = await page.evaluate(() =>
          [...document.querySelectorAll<SVGSVGElement>("svg[data-inf-drawing]")].map((svg) => ({
            drawing: svg.getAttribute("data-inf-drawing"),
            visible: svg.getBoundingClientRect().width > 0,
            width: svg.getBoundingClientRect().width,
            // The rendered scale: drawn width over the drawing's own width in units.
            scale: svg.getBoundingClientRect().width / svg.viewBox.baseVal.width,
          })),
        );
        expect(shown.filter((svg) => svg.visible).map((svg) => svg.drawing)).toEqual([drawing]);
        const visible = shown.find((svg) => svg.visible);
        expect(visible?.width ?? 0).toBeLessThanOrEqual(width);
        // The plan's floor: the 12.5 unit labels draw at 11 px or more.
        expect((visible?.scale ?? 0) * 12.5).toBeGreaterThanOrEqual(11);
        await page.locator(`svg[data-inf-drawing="${drawing}"]`).click();
        await page.waitForFunction(
          () => (window as unknown as { heard: unknown[] }).heard.length > 0,
        );
        const heard = (await page.evaluate(
          () => (window as unknown as { heard: { pictures: { src: string }[] }[] }).heard,
        )) as { pictures: { src: string }[] }[];
        expect(heard).toHaveLength(1);
        expect(heard[0]?.pictures).toHaveLength(1);
        const drawn = decodeURIComponent(
          heard[0]?.pictures[0]?.src.split(",").slice(1).join(",") ?? "",
        );
        expect(drawn).toContain(`data-inf-drawing="${drawing}"`);
        // The picture the viewer gets is shown, never the tall copy's hiding style.
        expect(drawn.match(/^<svg[^>]*>/)?.[0] ?? "").not.toContain("display:none");
      } finally {
        await page.close();
      }
    },
  );
});
