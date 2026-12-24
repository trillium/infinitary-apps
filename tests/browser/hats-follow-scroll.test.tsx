import { DEFAULT_HATS, HAT_COLOR_KEYS, HAT_SHAPE_KEYS, parseHatStyle } from "@shared/hats";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { HatsOverlay } from "../../src/renderer/src/hats/HatsOverlay";
import {
  applyHats,
  releaseRescan,
  rescanHats,
  resetHats,
  startTaking,
} from "../../src/renderer/src/hats/hatsState";
import { trackFrame } from "../../src/renderer/src/plugins/frames/frameFocus";
import { APP_WINDOW } from "./window";

/**
 * Intent: the captain's ask in FORK-1564, "When I scroll a page the hats
 * remain on the screen in their original positions. What should happen is
 * that the hats should be applied to the text itself". Each hat moves with
 * its word as a column, a card's frame inside it, a text box or a fold that
 * scrolls its own text scrolls, before any scan reads the window again: the
 * rounds are held, as a running Talon command or hat mode holds them, so only
 * the follow can move a hat. A hat whose word left the column, or whose row a
 * long list stopped drawing, hides, a header that sticks keeps its hat, and
 * the next scan draws each kept hat where the follow already had it.
 */

const SCROLL = 64;
const CARD_LINE = {
  owner: 1,
  base: 0,
  text: "cardword",
  from: 0,
  to: 8,
  top: 12,
  left: 12,
  font: 16,
  field: 0,
};
const controller = {
  hatsRead: async () => ({ seq: 1, lines: [CARD_LINE], values: [] }),
  // A monospace page: each character is 9 px wide from the line's left.
  hatsPlace: async (_seq: number, at: [number, number][]) =>
    at.map(([, offset]) => [CARD_LINE.left + offset * 9 + 4, CARD_LINE.top]),
  hatsAct: async () => "done",
  hatsSpace: () => {},
};

let root: Root;
let heard: ((press: unknown) => void) | null = null;

const settle = () => act(() => new Promise((done) => setTimeout(done, 400)));
/** Two drawn frames: a scroll's event is sent in the first, before its animation callbacks. */
const drawn = () =>
  act(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
const hatOf = (word: string) =>
  [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")].find(
    (hat) => hat.dataset.hatWord === word,
  );
const shows = (hat: HTMLElement) => getComputedStyle(hat).visibility !== "hidden";
const column = () => document.getElementById("column") as HTMLElement;
const box = () => document.getElementById("box") as HTMLTextAreaElement;
/** A fold that scrolls its own text, as a tool result's fold in the Crewmate tab does (`.fm-crew-out`). */
const fold = () => document.getElementById("fold") as HTMLElement;

/** The box of a word of the column or the fold, read from its own text node. */
function wordBox(word: string): DOMRect {
  for (const element of document.querySelectorAll("#column p, #column h3, #fold")) {
    const node = element.firstChild as Text;
    const match = new RegExp(`(^|\\s)${word}(?=\\s|$)`).exec(node.data);
    if (!match) continue;
    const start = match.index + (match[1] ?? "").length;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + word.length);
    return range.getBoundingClientRect();
  }
  throw new Error(`no word ${word}`);
}

/** Where a word's hat sits against the word itself: its middle from the word's left, and its top from the word's top. */
function hatAgainstWord(word: string): { x: number; y: number } {
  const hat = hatOf(word)?.getBoundingClientRect();
  if (!hat) throw new Error(`no hat over ${word}`);
  const text = wordBox(word);
  return { x: hat.left + hat.width / 2 - text.left, y: hat.top - text.top };
}

const COLUMN_WORDS = Array.from({ length: 24 }, (_, n) => `kiwi${n} plum${n}`);

beforeEach(async () => {
  await page.viewport(APP_WINDOW.width, APP_WINDOW.height);
  heard = null;
  Object.assign(window, {
    infinitary: {
      keyboard: {
        record: async () => {},
        onRecorded: (listener: (press: unknown) => void) => {
          heard = listener;
          return () => {
            heard = null;
          };
        },
      },
      settings: { onHats: () => () => {}, getHats: () => new Promise(() => {}) },
    },
  });
  const paragraphs = COLUMN_WORDS.map((words) => `<p style="margin:8px">${words}</p>`);
  // The card sits after the fourth paragraph, so it shows at the start and stays in view after the scroll.
  paragraphs.splice(
    4,
    0,
    `<iframe style="display:block;width:300px;height:60px;border:0;margin:8px"></iframe>`,
  );
  document.body.innerHTML = `
    <div id="column" style="position:fixed;left:20px;top:60px;width:360px;height:460px;overflow-y:auto;font:16px monospace;background:#fff">
      <h3 style="position:sticky;top:0;margin:0;padding:4px 8px;background:#eee;font:16px monospace">header</h3>
      ${paragraphs.join("")}
    </div>
    <textarea id="box" style="position:fixed;left:420px;top:60px;width:240px;height:100px;font:16px monospace;line-height:20px;padding:4px;border:1px solid #888;resize:none">${Array.from({ length: 14 }, (_, n) => `reed${n} moss${n}`).join("\n")}</textarea>
    <div id="fold" style="position:fixed;left:420px;top:220px;width:240px;height:100px;overflow:auto;white-space:pre-wrap;font:16px monospace;line-height:20px;padding:4px;background:#fff">${Array.from({ length: 14 }, (_, n) => `fern${n} sage${n}`).join("\n")}</div>`;
  resetHats();
  applyHats(DEFAULT_HATS);
  trackFrame(
    { current: document.querySelector("iframe") as HTMLIFrameElement },
    controller as never,
  );
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<HatsOverlay />));
});

afterEach(async () => {
  releaseRescan();
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

test("hats move with their words as a column, a card in it, a text box and a fold scroll, before any scan", async () => {
  await settle();
  const landed = rescanHats(true);
  await settle();
  await landed;
  // Words that show at the start and still show below the header after the scroll.
  const kept = ["kiwi3", "plum3", "kiwi5", "plum6", "fern2", "sage3"];
  const against = Object.fromEntries(kept.map((word) => [word, hatAgainstWord(word)]));
  const gone = ["kiwi0", "plum0"].filter((word) => hatOf(word));
  expect(gone.length).toBeGreaterThan(0);
  const header = { hat: hatOf("header")?.getBoundingClientRect(), at: hatAgainstWord("header") };
  const card = hatOf("cardword")?.getBoundingClientRect();
  const boxHats = ["reed0", "reed2", "reed3"].map((word) => hatOf(word)?.getBoundingClientRect());
  expect(card).toBeTruthy();
  expect(boxHats.every(Boolean)).toBe(true);
  expect(hatOf("fern0")).toBeTruthy();
  const lines = 2;
  const boxScroll = lines * 20;

  column().scrollTop = SCROLL;
  box().scrollTop = boxScroll;
  fold().scrollTop = boxScroll;
  await drawn();

  for (const word of kept) {
    const now = hatAgainstWord(word);
    expect(Math.abs(now.x - (against[word]?.x ?? Number.NaN)), word).toBeLessThan(0.5);
    expect(Math.abs(now.y - (against[word]?.y ?? Number.NaN)), word).toBeLessThan(0.5);
  }
  // The column's first paragraph scrolled above the column's top, out of sight, as the fold's first line did above the fold's.
  for (const word of [...gone, "fern0"])
    expect(shows(hatOf(word) as HTMLElement), word).toBe(false);
  // The header sticks at the column's top, and its hat stays over it.
  expect(hatOf("header")?.getBoundingClientRect().top).toBeCloseTo(
    header.hat?.top ?? Number.NaN,
    0,
  );
  expect(hatAgainstWord("header").y).toBeCloseTo(header.at.y, 0);
  expect(hatOf("cardword")?.getBoundingClientRect().top).toBeCloseTo((card?.top ?? 0) - SCROLL, 0);
  // The box's first two lines scrolled out of the box; the third and fourth moved up two lines.
  expect(shows(hatOf("reed0") as HTMLElement)).toBe(false);
  expect(hatOf("reed2")?.getBoundingClientRect().top).toBeCloseTo(
    (boxHats[1]?.top ?? 0) - boxScroll,
    0,
  );
  expect(hatOf("reed3")?.getBoundingClientRect().top).toBeCloseTo(
    (boxHats[2]?.top ?? 0) - boxScroll,
    0,
  );

  // The next scan finds each kept word where the follow had already drawn its hat.
  const followed = Object.fromEntries(
    kept.map((word) => [word, hatOf(word)?.getBoundingClientRect().top ?? Number.NaN]),
  );
  releaseRescan();
  await settle();
  for (const word of kept)
    expect(hatOf(word)?.getBoundingClientRect().top, word).toBeCloseTo(followed[word] ?? 0, 0);
});

test("hat mode's held hats follow a scroll, a dropped row's hat hides, and the keys still take the same word", async () => {
  await settle();
  await act(async () => startTaking());
  await settle();
  const word = "kiwi6";
  const against = hatAgainstWord(word);
  const style = hatOf(word)?.dataset.hat ?? "";
  // A long list stops drawing a row far outside its box and keeps its height in a spacer (docs/renderer.md, "Long lists").
  const dropped = [...column().querySelectorAll("p")].find((row) =>
    row.textContent?.startsWith("kiwi8 "),
  ) as HTMLElement;
  expect(hatOf("kiwi8")).toBeTruthy();
  const spacer = document.createElement("div");
  spacer.style.height = `${dropped.offsetHeight}px`;
  spacer.style.margin = "8px";
  dropped.replaceWith(spacer);
  column().scrollTop = SCROLL;
  await drawn();
  const now = hatAgainstWord(word);
  expect(Math.abs(now.x - against.x)).toBeLessThan(0.5);
  expect(Math.abs(now.y - against.y)).toBeLessThan(0.5);
  expect(hatOf(word)?.dataset.hat).toBe(style);
  expect(shows(hatOf("kiwi8") as HTMLElement)).toBe(false);

  const split = style.lastIndexOf("-");
  const parsed = parseHatStyle(style.slice(0, split));
  const char = style.slice(split + 1);
  const press = (key: string, shift = false) =>
    act(async () =>
      heard?.({
        key,
        code: `Key${key.toUpperCase()}`,
        meta: false,
        ctrl: false,
        alt: false,
        shift,
      }),
    );
  if (parsed && parsed.color !== "default")
    await press(HAT_COLOR_KEYS[parsed.color].toUpperCase(), true);
  if (parsed && parsed.shape !== "default")
    await press(HAT_SHAPE_KEYS[parsed.shape].toUpperCase(), true);
  await press(char);
  expect(window.getSelection()?.toString()).toBe(word);
});
