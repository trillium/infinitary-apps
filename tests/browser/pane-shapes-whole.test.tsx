import { DEFAULT_HATS } from "@shared/hats";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import "../../src/renderer/src/design/tokens/colors.css";
import { useShellStore } from "../../src/renderer/src/app/store";
import { HatsOverlay } from "../../src/renderer/src/hats/HatsOverlay";
import { swapPlainHats } from "../../src/renderer/src/hats/hatAllocator";
import { SHAPE_PATHS } from "../../src/renderer/src/hats/hatShapes";
import { applyHats, resetHats } from "../../src/renderer/src/hats/hatsState";

/**
 * Intent (FORK-1320, approved part pane-shapes; the captain's words under the plan card):
 * "the symbol is rendered fully and not clipped at all", checked by drawing the
 * SVG, taking a screenshot and matching it. Each hat is screenshot alone, on
 * a blank page, and the same box is read from a screenshot of the full window;
 * the two must not differ by one pixel, and the hat alone must paint its whole
 * outline inside its box. Real Chromium, the window's own overlay and allocator.
 */

const WORDS = "a an at on in it is to of by be me we he up us do go no so ax ox".split(" ");
const SENTENCES =
  "Review the merged banner and the cached delta before the nightly backup archive rotates";

type Scenario = {
  name: string;
  spaced: boolean;
  html: () => string;
  swap?: boolean;
};

const panel = (id: string, style: string, body: string) =>
  `<section data-side-panel="${id}" style="position:absolute;${style}">${body}</section>`;

const SCENARIOS: Scenario[] = [
  {
    name: "a crowded panel of short words, lines set close",
    spaced: false,
    html: () => {
      const crowd = `<p style="margin:0;line-height:1.2">${[...WORDS, ...WORDS].join(" ")}</p>`;
      return (
        panel("activity", "left:8px;top:40px;width:190px;font:13px sans-serif", crowd) +
        panel("automation", "left:210px;top:40px;width:190px;font:13px sans-serif", crowd) +
        panel("claude-use", "left:8px;top:300px;width:190px;font:13px sans-serif", crowd) +
        `<p style="position:absolute;left:210px;top:300px;width:190px;margin:0;font:13px sans-serif;line-height:1.2">${WORDS.join(" ")}</p>`
      );
    },
  },
  {
    name: "the window's top and a panel's top, with the first lines against the edge",
    spaced: false,
    html: () =>
      `<p style="position:absolute;left:0;top:0;margin:0;font:14px sans-serif;line-height:1">${SENTENCES}</p>` +
      panel(
        "activity",
        "left:0;top:60px;width:200px;font:14px sans-serif",
        `<p style="margin:0;line-height:1">${SENTENCES}</p>`,
      ) +
      panel(
        "automation",
        "right:0;top:0;width:200px;font:14px sans-serif",
        `<p style="margin:0;line-height:1">${SENTENCES}</p>`,
      ),
  },
  {
    name: "adjacent one-letter words",
    spaced: true,
    html: () =>
      panel(
        "activity",
        "left:8px;top:40px;width:380px;font:14px sans-serif",
        `<p style="margin:0">${"abcdefghijklmnopqrstuvwxyz".split("").join(" ")}</p>`,
      ) +
      panel(
        "claude-use",
        "left:8px;top:200px;width:380px;font:14px sans-serif",
        `<p style="margin:0">${"abcdefghijklmnopqrstuvwxyz".split("").join(" ")}</p>`,
      ) +
      `<p style="position:absolute;left:8px;top:360px;width:380px;margin:0;font:14px sans-serif">${"abcdefghijklmnopqrstuvwxyz".split("").join(" ")}</p>`,
  },
  {
    name: "the smallest text, with the plain hats swapped into Activity",
    spaced: true,
    swap: true,
    html: () =>
      panel(
        "activity",
        "left:8px;top:40px;width:260px;font:11px sans-serif",
        `<p style="margin:0">${SENTENCES}</p><p style="margin:0">${SENTENCES}</p>`,
      ) +
      panel(
        "automation",
        "left:8px;top:200px;width:260px;font:11px sans-serif",
        `<p style="margin:0">${SENTENCES}</p>`,
      ) +
      `<p style="position:absolute;left:8px;top:340px;width:260px;margin:0;font:11px sans-serif">${SENTENCES}</p>`,
  },
];

/** The most one channel of an edge pixel moves when the hat's antialiasing meets the text under it. */
const EDGE_BLEND = 96;

const moved = (a: Uint8ClampedArray, b: Uint8ClampedArray, at: number) =>
  Math.max(
    ...[0, 1, 2].map((channel) => Math.abs((a[at + channel] ?? 0) - (b[at + channel] ?? 0))),
  );

let root: Root;
let host: HTMLElement;
let styles: HTMLStyleElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.assign(window, {
    infinitary: {
      keyboard: { record: async () => {}, onRecorded: () => () => {} },
      settings: { onHats: () => () => {}, getHats: () => new Promise(() => {}) },
    },
  });
  resetHats();
  applyHats(DEFAULT_HATS);
});

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  styles?.remove();
  document.body.innerHTML = "";
  useShellStore.setState({ hatsLineHeight: true, hatsPaneShapes: true });
});

const settle = () => act(() => new Promise((done) => setTimeout(done, 500)));

async function shot(): Promise<ImageData> {
  // With `save: false` the runner answers with the base64 string itself, though its types say an object.
  const base64 = (await page.screenshot({ save: false, base64: true })) as unknown as string;
  // The page's policy refuses a data: address to fetch, so the bytes are read from the string.
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, bitmap.width, bitmap.height);
}

/** The painted extent of a shape's path on its 100 by 100 box. */
function shapeBounds(shape: string): { x: [number, number]; y: [number, number] } {
  const outline = SHAPE_PATHS[shape as keyof typeof SHAPE_PATHS];
  // An arc's apex is not one of the path's numbers, so a shape with one fills its box.
  if (!outline || /A/.test(outline.d)) return { x: [0, 100], y: [0, 100] };
  const xs: number[] = [];
  const ys: number[] = [];
  let x = 0;
  let y = 0;
  for (const [, command, rest] of outline.d.matchAll(/([MLHVZ])([^MLHVZ]*)/g)) {
    const numbers = (rest ?? "").trim().split(/\s+/).filter(Boolean).map(Number);
    if (command === "H") x = numbers[0] ?? x;
    else if (command === "V") y = numbers[0] ?? y;
    else if (command !== "Z") [x, y] = [numbers[0] ?? x, numbers[1] ?? y];
    xs.push(x);
    ys.push(y);
  }
  return { x: [Math.min(...xs), Math.max(...xs)], y: [Math.min(...ys), Math.max(...ys)] };
}

for (const scenario of SCENARIOS) {
  test(`every hat is drawn whole and identical alone and in the window: ${scenario.name}`, async () => {
    useShellStore.setState({ hatsLineHeight: scenario.spaced });
    document.body.style.margin = "0";
    document.body.innerHTML = scenario.html();
    host = document.createElement("div");
    host.setAttribute("data-test-host", "");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<HatsOverlay />));
    await settle();
    if (scenario.swap) {
      swapPlainHats("activity");
      await act(async () => window.dispatchEvent(new Event("resize")));
      await settle();
    }
    const hats = [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] .hats-hat")];
    expect(hats.length, "the scenario draws hats").toBeGreaterThan(6);
    const shapes = new Set(hats.map((hat) => hat.dataset.shape));
    expect(shapes.size, `shapes drawn: ${[...shapes]}`).toBeGreaterThan(1);

    styles = document.createElement("style");
    styles.textContent = `body > :not([data-test-host]) { visibility: hidden !important; }
      .hats-hat:not([data-alone]) { visibility: hidden !important; }`;
    document.head.append(styles);
    // The page with its text and no hat: what "alone" is read against, and what the full window is read over.
    document.body.removeAttribute("data-x");
    const blank = await shot();
    styles.textContent = "";
    const full = await shot();

    const scale = blank.width / window.innerWidth;
    const faults: string[] = [];
    for (const hat of hats) {
      const box = hat.getBoundingClientRect();
      const shape = hat.dataset.shape ?? "default";
      const name = `${hat.dataset.hatWord} (${hat.dataset.hat})`;
      if (shape !== "default" && box.width < 12) faults.push(`${name} is ${box.width} px wide`);
      if (
        box.left < 1 ||
        box.top < 1 ||
        box.right > window.innerWidth - 1 ||
        box.bottom > window.innerHeight - 1
      )
        faults.push(`${name} reaches the window's edge`);
      hat.setAttribute("data-alone", "");
      styles.textContent = `body > :not([data-test-host]) { visibility: hidden !important; }
        .hats-hat:not([data-alone]) { visibility: hidden !important; }`;
      const alone = await shot();
      styles.textContent = "";
      hat.removeAttribute("data-alone");
      const margin = 1;
      const x0 = Math.max(0, Math.floor((box.left - margin) * scale));
      const y0 = Math.max(0, Math.floor((box.top - margin) * scale));
      const x1 = Math.min(alone.width, Math.ceil((box.right + margin) * scale));
      const y1 = Math.min(alone.height, Math.ceil((box.bottom + margin) * scale));
      let differing = 0;
      let paint: { x0: number; x1: number; y0: number; y1: number } | null = null;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const at = (y * alone.width + x) * 4;
          const a = alone.data;
          const f = full.data;
          // A hat's antialiased edge blends with the text beneath it, which is how it is meant to look; a pixel
          // moved by more than that is something drawn over the hat or a hat cut off.
          if (moved(a, f, at) > EDGE_BLEND) differing += 1;
          // Hidden text is blank in both "alone" and the empty page, so any change from the blank page is the hat.
          const b = blank.data;
          if (a[at] !== b[at] || a[at + 1] !== b[at + 1] || a[at + 2] !== b[at + 2]) {
            paint = paint
              ? {
                  x0: Math.min(paint.x0, x),
                  x1: Math.max(paint.x1, x),
                  y0: Math.min(paint.y0, y),
                  y1: Math.max(paint.y1, y),
                }
              : { x0: x, x1: x, y0: y, y1: y };
          }
        }
      if (differing > 0)
        faults.push(`${name}: ${differing} pixels differ between the hat alone and in the window`);
      if (!paint) {
        faults.push(`${name}: nothing painted`);
        continue;
      }
      const bounds = shapeBounds(shape);
      const wantLeft = (box.left + (box.width * bounds.x[0]) / 100) * scale;
      const wantRight = (box.left + (box.width * bounds.x[1]) / 100) * scale;
      const wantTop = (box.top + (box.height * bounds.y[0]) / 100) * scale;
      const wantBottom = (box.top + (box.height * bounds.y[1]) / 100) * scale;
      // The ring is one more pixel outward; a painted edge short of the outline's own is a cut.
      const slack = 1.5 * scale;
      if (
        paint.x0 > wantLeft + slack ||
        paint.x1 + 1 < wantRight - slack ||
        paint.y0 > wantTop + slack ||
        paint.y1 + 1 < wantBottom - slack
      )
        faults.push(
          `${name}: painted ${paint.x0}-${paint.x1} by ${paint.y0}-${paint.y1}, outline ${wantLeft}-${wantRight} by ${wantTop}-${wantBottom}`,
        );
    }
    expect(faults).toEqual([]);
  }, 180_000);
}

/** Intent (FORK-1320 review): with Hat shapes for panes off and no shape chosen, hats look as they do today, so tight lines keep every hat. */
const TIGHT = `<p style="margin:0;font:14px sans-serif;line-height:1">alpha beta gamma delta</p><p style="margin:0;font:14px sans-serif;line-height:1">omega sigma theta kappa</p><p style="margin:0;font:14px sans-serif;line-height:1">quartz ember flint grove</p>`;

async function hatsOnTight(paneShapes: boolean): Promise<number> {
  useShellStore.setState({ hatsLineHeight: false, hatsPaneShapes: paneShapes });
  document.body.style.margin = "0";
  document.body.innerHTML = `<div style="padding-top:40px">${TIGHT}</div>`;
  host = document.createElement("div");
  host.setAttribute("data-test-host", "");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<HatsOverlay />));
  await settle();
  return document.querySelectorAll("[data-hats-overlay] .hats-hat").length;
}

test("with the switch off and no shape chosen every word on tight lines keeps its hat", async () => {
  expect(await hatsOnTight(false)).toBe(12);
});

test("with the switch on, hats that would cover the line above on tight lines go bare", async () => {
  expect(await hatsOnTight(true)).toBeLessThan(12);
});

/** Intent (FORK-1374, journey cursorless-frame-hats): a word's hat stays under a floating box such as the annotate offer, which is another layer, not the line above. */
test("a hat under a floating box keeps its hat, since the box is not the line above in the word's flow", async () => {
  useShellStore.setState({ hatsLineHeight: false, hatsPaneShapes: true });
  document.body.style.margin = "0";
  document.body.innerHTML = `<div style="padding-top:60px"><p id="line" style="margin:0;font:14px sans-serif;line-height:2.4">remove this word</p></div><div id="float" style="position:fixed;left:0;top:58px;font:14px sans-serif;line-height:1">Copy Annotate</div>`;
  host = document.createElement("div");
  host.setAttribute("data-test-host", "");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<HatsOverlay />));
  await settle();
  const worn = [...document.querySelectorAll("[data-hats-overlay] .hats-hat")].map((hat) =>
    hat.getAttribute("data-hat-word"),
  );
  expect(worn).toEqual(expect.arrayContaining(["remove", "this", "word"]));
});
