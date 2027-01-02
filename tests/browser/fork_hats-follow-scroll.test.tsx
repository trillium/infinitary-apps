import { DEFAULT_HATS, HAT_COLOR_KEYS, HAT_SHAPE_KEYS, parseHatStyle } from "@shared/hats";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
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
 *
 * The captain then held the change "until hats move in step": hats moved by a
 * scroll listener trail their words, since the page hears of a scroll a frame
 * or more after the browser drew it. So a page that never hears of a scroll
 * still shows each hat over its word. What moves with a hat or covers it stays
 * so: the name in an empty box goes with its hat, and hat mode's line reads
 * clear of the hats under it, as before hats moved with a scroll.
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
/** While set, no scroll event reaches the overlay, so only the browser's own scroll can move a hat. */
let deaf = false;
const deafen = (event: Event) => {
  if (deaf) event.stopImmediatePropagation();
};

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
/** The name the overlay writes inside an empty text box. */
const nameOf = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hats-label]")].find(
    (label) => label.textContent === name,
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

/** A scroller of words in lines 20 px tall, under `style`. */
const scroller = (id: string, style: string, words: string) =>
  `<div id="${id}" style="overflow:auto;white-space:pre;font:16px monospace;line-height:20px;background:#fff;${style}">${words}</div>`;
const lines = (word: string) => Array.from({ length: 14 }, (_, n) => `${word}${n}`).join("\n");

/** The box of a word in `holder`'s own text. */
function wordIn(holder: HTMLElement, word: string): DOMRect {
  const node = holder.firstChild as Text;
  const start = node.data.split(/\s/).includes(word) ? node.data.indexOf(word) : -1;
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, start + word.length);
  return range.getBoundingClientRect();
}

/** How far a word's hat sits from the word, across and up. */
function gapTo(holder: HTMLElement, word: string): { x: number; y: number } {
  const hat = hatOf(word)?.getBoundingClientRect();
  if (!hat) throw new Error(`no hat over ${word}`);
  const text = wordIn(holder, word);
  return { x: hat.left - text.left, y: hat.top - text.top };
}

beforeEach(async () => {
  await page.viewport(APP_WINDOW.width, APP_WINDOW.height);
  heard = null;
  deaf = false;
  // Ahead of the overlay's own listener on the window.
  window.addEventListener("scroll", deafen, { capture: true });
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
      settings: {
        onHats: () => () => {},
        getHats: () => new Promise(() => {}),
        onCursorlessEngine: () => () => {},
        getCursorlessEngine: () => new Promise(() => {}),
      },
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
  window.removeEventListener("scroll", deafen, { capture: true });
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

test("hats move in step: a page that never hears of the scroll shows each hat over its word", async () => {
  column().insertAdjacentHTML(
    "afterbegin",
    scroller("inner", "height:100px;margin:80px 8px 8px", lines("nest")),
  );
  document.body.insertAdjacentHTML(
    "beforeend",
    // A pane laid out from its end, as the record pane and a side panel's newest line are, scrolls into negative numbers.
    `<div id="ended" style="position:fixed;left:700px;top:60px;width:200px;height:100px;overflow:auto;display:flex;flex-direction:column-reverse;background:#fff"><div id="endedWords" style="flex:none;white-space:pre;font:16px monospace;line-height:20px">${lines("dusk")}</div></div>${scroller(
      "wide",
      "position:fixed;left:700px;top:220px;width:200px;height:60px",
      "west1 west2 west3 west4 west5 west6 west7",
    )}`,
  );
  const inner = document.getElementById("inner") as HTMLElement;
  const ended = document.getElementById("ended") as HTMLElement;
  const endedWords = document.getElementById("endedWords") as HTMLElement;
  const wide = document.getElementById("wide") as HTMLElement;
  const place = () => ({
    column: hatAgainstWord("kiwi3"),
    inner: gapTo(inner, "nest3"),
    fold: hatAgainstWord("fern3"),
    ended: gapTo(endedWords, "dusk10"),
    wide: gapTo(wide, "west3"),
  });
  await settle();
  const before = place();
  const card = hatOf("cardword")?.getBoundingClientRect().top ?? Number.NaN;
  const typed = hatOf("reed3")?.getBoundingClientRect().top ?? Number.NaN;

  deaf = true;
  column().scrollTop = SCROLL;
  inner.scrollTop = 40;
  fold().scrollTop = 40;
  box().scrollTop = 40;
  ended.scrollTop = -40;
  wide.scrollLeft = 30;
  await drawn();

  const after = place();
  for (const pane of Object.keys(before) as (keyof typeof before)[]) {
    expect.soft(Math.abs(after[pane].x - before[pane].x), pane).toBeLessThan(0.5);
    expect.soft(Math.abs(after[pane].y - before[pane].y), pane).toBeLessThan(0.5);
  }
  expect.soft(hatOf("cardword")?.getBoundingClientRect().top, "card").toBeCloseTo(card - SCROLL, 0);
  expect.soft(hatOf("reed3")?.getBoundingClientRect().top, "text box").toBeCloseTo(typed - 40, 0);
});

test("hats move in step far down a transcript longer than one animation covers", async () => {
  const FAR = 420_000;
  column().insertAdjacentHTML("beforeend", `<div style="height:${FAR}px"></div>`);
  const last = document.createElement("p");
  last.textContent = "faraway";
  column().append(last);
  column().scrollTop = column().scrollHeight;
  await settle();
  const before = gapTo(last, "faraway");
  deaf = true;
  column().scrollTop -= 60;
  await drawn();
  const after = gapTo(last, "faraway");
  expect(Math.abs(after.x - before.x)).toBeLessThan(0.5);
  expect(Math.abs(after.y - before.y)).toBeLessThan(0.5);
});

test.each([
  ["a browser that moves hats with its scroll", true],
  // The web view may be open in one.
  ["a browser without scroll timelines", false],
])(
  "in %s, hats move with their words as a column, a card in it, a text box and a fold scroll, before any scan",
  async (_browser, timelines) => {
    if (!timelines) vi.stubGlobal("ScrollTimeline", undefined);
    // Two empty boxes the overlay writes the names of: one scrolls out of the column with its line, one stays in view.
    const rows = column().querySelectorAll("p");
    for (const [row, name] of [
      [0, "leaver"],
      [5, "keeper"],
    ] as const)
      rows[row]?.insertAdjacentHTML(
        "beforeend",
        ` <input aria-label="${name}" style="width:90px;height:16px;padding:0;border:0;font:16px monospace">`,
      );
    const keeper = column().querySelector('[aria-label="keeper"]') as HTMLElement;
    const nameAgainstBox = () =>
      (nameOf("keeper")?.getBoundingClientRect().top ?? Number.NaN) -
      keeper.getBoundingClientRect().top;
    await settle();
    const landed = rescanHats(true);
    await settle();
    await landed;
    // Words that show at the start and still show below the header after the scroll.
    const kept = ["kiwi3", "plum3", "kiwi5", "plum6", "fern2", "sage3"];
    const against = Object.fromEntries(kept.map((word) => [word, hatAgainstWord(word)]));
    const gone = ["kiwi0", "plum0"].filter((word) => hatOf(word));
    expect(gone.length).toBeGreaterThan(0);
    const named = nameAgainstBox();
    expect(named).not.toBeNaN();
    expect(nameOf("leaver")).toBeTruthy();
    const header = { hat: hatOf("header")?.getBoundingClientRect(), at: hatAgainstWord("header") };
    const card = hatOf("cardword")?.getBoundingClientRect();
    const boxHats = ["reed0", "reed2", "reed3"].map((word) => hatOf(word)?.getBoundingClientRect());
    expect(card).toBeTruthy();
    expect(boxHats.every(Boolean)).toBe(true);
    expect(hatOf("fern0")).toBeTruthy();
    const boxScroll = 2 * 20;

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
    // The name in an empty box goes with its box, and hides with it.
    expect.soft(Math.abs(nameAgainstBox() - named), "keeper").toBeLessThan(0.5);
    expect.soft(shows(nameOf("leaver") as HTMLElement), "leaver").toBe(false);
    // The header sticks at the column's top, and its hat stays over it.
    expect(hatOf("header")?.getBoundingClientRect().top).toBeCloseTo(
      header.hat?.top ?? Number.NaN,
      0,
    );
    expect(hatAgainstWord("header").y).toBeCloseTo(header.at.y, 0);
    expect(hatOf("cardword")?.getBoundingClientRect().top).toBeCloseTo(
      (card?.top ?? 0) - SCROLL,
      0,
    );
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
  },
);

test("hat mode's line covers the hats of the words under it", async () => {
  document.body.insertAdjacentHTML(
    "beforeend",
    scroller(
      "under",
      "position:fixed;left:0;right:0;top:0;height:56px",
      Array.from({ length: 4 }, (_, n) =>
        Array.from({ length: 30 }, (_, at) => `${"abcd"[n]}${at}`).join(" "),
      ).join("\n"),
    ),
  );
  await settle();
  await act(async () => startTaking());
  await settle();
  const line = document.querySelector("[data-hats-status]") as HTMLElement;
  const box = line.getBoundingClientRect();
  const middles = [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")].map(
    (hat) => {
      const at = hat.getBoundingClientRect();
      return { x: at.left + at.width / 2, y: at.top + at.height / 2 };
    },
  );
  const covered = middles.filter(
    ({ x, y }) => x > box.left && x < box.right && y > box.top && y < box.bottom,
  );
  expect(covered.length).toBeGreaterThan(0);
  // The overlay lets every click through, so the topmost of what it draws is asked with that off.
  (document.querySelector("[data-hats-overlay]") as HTMLElement).style.pointerEvents = "auto";
  for (const { x, y } of covered)
    expect(line.contains(document.elementFromPoint(x, y)), `${x},${y}`).toBe(true);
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
