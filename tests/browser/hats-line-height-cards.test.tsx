import { DEFAULT_HATS, HATS_LINE_HEIGHT_MARK } from "@shared/hats";
import type { Appearance } from "@shared/preferences";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { rescanHats } from "../../src/renderer/src/hats/hatsState";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, cardBodyFrame, inCardBody, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Intent: FORK-910, the captain's "a line height toggle inside Infinitary to
 * make it so that the hats sit outside of the text", which the task covers
 * on "the window, cards and panels where hats draw" (docs/hats.md, "Line
 * height for hats"). A card's body is a page of its own that the window's
 * style does not reach, so its bridge spaces its lines: a hat over a word on
 * a wrapped line of the body sits clear of the letters of the line above,
 * and off, hidden hats and Cursorless off give the page its own spacing back.
 * A drawing, where no hat is drawn, keeps the page's own spacing throughout,
 * so words sized to fill its box stay inside it (FORK-961's page-spacing-svg).
 */

const TITLE = "Choose which export files to keep";
const PARAGRAPH =
  "The export holds three files: the quarterly report as a spreadsheet, the same figures as a printable page, and the raw rows the reviewers asked for last week. Keep the ones the team still reads and delete the rest before the Monday meeting starts, so nobody opens an old copy by mistake.";

type Box = { left: number; top: number; right: number; bottom: number };
const DRAWING: [string, string] = ["Report 4 MB, printable page 2 MB", "Raw rows 9 MB"];

type BodyWords = { boxes: Box[]; lineHeight: number; drawing: number[] };

/**
 * Inside the body's page: each word's text box in the page's pixels, the
 * paragraph's line height, and the line height of each line of the drawing.
 */
function readBody(): BodyWords {
  const paragraph = document.querySelector("p");
  if (!paragraph) throw new Error("The card's body has no paragraph");
  const boxes: Box[] = [];
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (const word of (node.textContent ?? "").matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const box = range.getBoundingClientRect();
      boxes.push({ left: box.left, top: box.top, right: box.right, bottom: box.bottom });
    }
  }
  const drawing = [...document.querySelectorAll("svg foreignObject div")].map((line) =>
    Number.parseFloat(getComputedStyle(line).lineHeight),
  );
  return { boxes, lineHeight: Number.parseFloat(getComputedStyle(paragraph).lineHeight), drawing };
}

/** The body's words with their text boxes in the window's pixels, where the window draws the hats. */
async function bodyWords(): Promise<BodyWords> {
  const read = await inCardBody(TITLE, readBody);
  const frame = cardBodyFrame(TITLE);
  if (!frame) throw new Error("The shown card draws no body");
  const rect = frame.getBoundingClientRect();
  const scale = frame.clientWidth > 0 ? rect.width / frame.clientWidth : 1;
  const left = rect.left + frame.clientLeft * scale;
  const top = rect.top + frame.clientTop * scale;
  return {
    lineHeight: read.lineHeight,
    drawing: read.drawing,
    boxes: read.boxes.map((box) => ({
      left: left + box.left * scale,
      top: top + box.top * scale,
      right: left + box.right * scale,
      bottom: top + box.bottom * scale,
    })),
  };
}

/**
 * For each hat over a word of the paragraph's second or later line, how far
 * its top sits below the bottom of the line above's letters: negative is a
 * hat over the line above.
 */
async function clearances(): Promise<{ word: string; line: number; gap: number }[]> {
  const { boxes } = await bodyWords();
  const lineTops = [...new Set(boxes.map((box) => Math.round(box.top)))].sort((a, b) => a - b);
  const result: { word: string; line: number; gap: number }[] = [];
  for (const hat of document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")) {
    const at = hat.getBoundingClientRect();
    const middle = at.left + at.width / 2;
    const below = boxes
      .filter((box) => box.left <= middle && middle <= box.right && box.top >= at.bottom - 1)
      .sort((a, b) => a.top - b.top)[0];
    // A hat over a word of the paragraph sits right above it, never a line or more up.
    if (!below || below.top - at.bottom > below.bottom - below.top) continue;
    const line = lineTops.indexOf(Math.round(below.top));
    if (line < 1) continue;
    const above = boxes.filter((box) => Math.round(box.top) === lineTops[line - 1]);
    result.push({
      word: hat.dataset.hatWord ?? "",
      line,
      gap: at.top - Math.max(...above.map((box) => box.bottom)),
    });
  }
  return result;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Whether hats sit over the paragraph's wrapped lines, each clear of the line
 * above, as a fresh read of the page draws them: the card settles a pixel or
 * two after it shows, and a hat drawn before that would measure that much off.
 */
async function allClear(): Promise<boolean> {
  await rescanHats(false);
  await nextFrame();
  await nextFrame();
  const placed = await clearances();
  return placed.length > 0 && placed.every((each) => each.gap >= 0);
}

const spaced = () => document.documentElement.hasAttribute(HATS_LINE_HEIGHT_MARK);
const bodyLineHeight = async () => (await bodyWords()).lineHeight;
const drawingLineHeights = async () => (await bodyWords()).drawing;

test("a card body's hats sit clear of the line above while the line height for hats is on, and the page's own spacing returns when it is off", async () => {
  const home = subscribed(
    await seededHome({ title: TITLE, paragraph: PARAGRAPH, drawing: DRAWING }),
  );
  const read = home["inf:settings:appearance:get"];
  if (!read || typeof read === "function") throw new Error("The home reads no appearance");
  let saved: Appearance = read;
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:settings:appearance:get", () => saved);
  bridge.answer("inf:settings:appearance:set", (appearance) => {
    saved = appearance;
    return saved;
  });
  await openSize();
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  await bodyDrawn(TITLE);
  await stageAtRest();

  // Section: with the setting on, as a fresh install has it, the body wraps
  // over several lines and every hat on its wrapped lines sits below the
  // letters of the line above.
  expect(saved.hatsLineHeight).toBeUndefined();
  await expect.poll(spaced).toBe(true);
  const lines = new Set((await bodyWords()).boxes.map((box) => Math.round(box.top)));
  expect(lines.size).toBeGreaterThanOrEqual(3);
  await expect.poll(allClear).toBe(true);
  const roomy = await bodyLineHeight();

  // Section: the window command turns it off, and the body takes the page's
  // own, tighter spacing; on again, the body is spaced as before and its hats
  // clear the line above again.
  bridge.push("inf:keyboard:command", { command: "hats.line-height" });
  await expect.poll(() => saved.hatsLineHeight).toBe(false);
  await expect.poll(bodyLineHeight).toBeLessThan(roomy);
  const own = await bodyLineHeight();
  const drawn = await drawingLineHeights();
  expect(drawn).toHaveLength(DRAWING.length);
  expect(drawn.every((height) => height > 0)).toBe(true);
  await expect.poll(async () => (await clearances()).length).toBeGreaterThan(0);
  bridge.push("inf:keyboard:command", { command: "hats.line-height" });
  await expect.poll(() => saved.hatsLineHeight).toBe(true);
  await expect.poll(bodyLineHeight).toBe(roomy);
  await expect.poll(allClear).toBe(true);

  // Section: while the body is spaced, the drawing keeps the page's own spacing.
  expect(await drawingLineHeights()).toEqual(drawn);

  // Section: a bigger hat spaces the body further apart, and its hats still
  // clear the line above.
  bridge.push("inf:settings:hats", { ...DEFAULT_HATS, sizeAdjustment: 100 });
  await expect.poll(bodyLineHeight).toBeGreaterThan(roomy);
  await expect.poll(allClear).toBe(true);
  expect(await drawingLineHeights()).toEqual(drawn);
  bridge.push("inf:settings:hats", DEFAULT_HATS);
  await expect.poll(bodyLineHeight).toBe(roomy);

  // Section: hidden hats and Cursorless off give the body its own spacing back.
  bridge.push("inf:keyboard:command", { command: "hats.toggle" });
  await expect.poll(spaced).toBe(false);
  await expect.poll(bodyLineHeight).toBe(own);
  bridge.push("inf:keyboard:command", { command: "hats.toggle" });
  await expect.poll(bodyLineHeight).toBe(roomy);
  bridge.push("inf:settings:hats", { ...DEFAULT_HATS, enabled: false });
  await expect.poll(spaced).toBe(false);
  await expect.poll(bodyLineHeight).toBe(own);
  bridge.push("inf:settings:hats", DEFAULT_HATS);
  await expect.poll(bodyLineHeight).toBe(roomy);
  await expect.poll(allClear).toBe(true);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
