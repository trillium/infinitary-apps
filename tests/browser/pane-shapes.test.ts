import { DEFAULT_HATS } from "@shared/hats";
import { PANE_SHAPES, paneShapeOf } from "@shared/paneShapes";
import { afterEach, expect, test } from "vitest";
import { useShellStore } from "../../src/renderer/src/app/store";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { placeHats, swapPlainHats } from "../../src/renderer/src/hats/hatAllocator";
import { applyHats } from "../../src/renderer/src/hats/hatsState";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { plainHolder } from "../../src/renderer/src/hats/paneSwap";
import { drawHats, installDoorPage, mount, noCommands } from "./cursorlessDoorKit";

/**
 * Intent (FORK-1320, approved part pane-shapes): each paired side panel gets
 * hats only from its own shape and every other word, the card area included,
 * wears plain hats; saying a shape alone swaps the plain style between the card
 * area and that pane, and each word keeps its letter and colour. The page is a
 * real Chromium layout; the words are an Activity feed, an Automation list, an
 * Inference use list and a card, with the allocator Cursorless's own.
 */

installDoorPage();

afterEach(() => useShellStore.setState({ hatsPaneShapes: true }));

const PANEL = (id: string, words: string) =>
  `<section data-side-panel="${id}" style="margin:4px;line-height:2.4"><p style="margin:0">${words}</p></section>`;

function page() {
  return mount(
    PANEL("activity", "review merged alpha banner cache delta") +
      PANEL("automation", "nightly backup archive rotate digest") +
      PANEL("claude-use", "tokens quota plan weekly reset") +
      `<article style="margin:4px;line-height:2.4"><p style="margin:0">hats pane swap first reading again</p></article>`,
  );
}

/** Each word's colour and letter, the shape left out: what a swap must not change. */
function identity(hats: { word: string; style: string; grapheme: string }[]) {
  return Object.fromEntries(
    hats.map((hat) => [hat.word, `${hat.style.split("-")[0]} ${hat.grapheme}`]),
  );
}

function shapeOf(style: string): string {
  return style.split("-")[1] ?? "plain";
}

function shapesByPane(hats: ReturnType<typeof drawHats>): Record<string, Set<string>> {
  const byWord: Record<string, string> = {};
  for (const panel of document.querySelectorAll("[data-side-panel]"))
    for (const word of panel.textContent?.split(" ") ?? [])
      byWord[word] = panel.getAttribute("data-side-panel") ?? "";
  const shapes: Record<string, Set<string>> = {};
  for (const hat of hats) {
    const pane = byWord[hat.word] ?? "card";
    shapes[pane] ??= new Set();
    shapes[pane].add(shapeOf(hat.style));
  }
  return shapes;
}

test("each pane's words wear only its own shape and the card area wears plain hats", () => {
  page();
  const hats = drawHats();
  const shapes = shapesByPane(hats);
  expect(shapes.activity).toEqual(new Set(["fox"]));
  expect(shapes.automation).toEqual(new Set(["curve"]));
  expect(shapes["claude-use"]).toEqual(new Set(["bolt"]));
  expect(shapes.card).toEqual(new Set(["plain"]));
  // Every hat is one style and letter of its own, so a spoken "blue fox air" names one word.
  const named = hats.map((hat) => `${hat.style} ${hat.grapheme}`);
  expect(new Set(named).size).toBe(named.length);
});

test("the pairing is the one the plan card picked: Activity fox, Automation curve, Inference use bolt", () => {
  expect(PANE_SHAPES.map((entry) => `${entry.pane} ${entry.shape}`)).toEqual([
    "activity fox",
    "automation curve",
    "claude-use bolt",
  ]);
  expect(paneShapeOf("activity")).toBe("fox");
});

test("saying fox gives Activity the plain hats, the card area the fox, keeps other panes and every word's letter and colour, and saying it again swaps back", () => {
  page();
  const first = drawHats();
  swapPlainHats("activity");
  expect(plainHolder()).toBe("activity");
  const swapped = drawHats();
  const shapes = shapesByPane(swapped);
  expect(shapes.activity).toEqual(new Set(["plain"]));
  expect(shapes.card).toEqual(new Set(["fox"]));
  expect(shapes.automation).toEqual(new Set(["curve"]));
  expect(shapes["claude-use"]).toEqual(new Set(["bolt"]));
  expect(identity(swapped)).toEqual(identity(first));
  swapPlainHats("activity");
  expect(plainHolder()).toBeNull();
  const back = drawHats();
  expect(back.map((hat) => hat.style)).toEqual(first.map((hat) => hat.style));
  expect(identity(back)).toEqual(identity(first));
});

test("saying another pane's shape while one holds the plain hats moves the plain hats there and the card area wears the new shape", () => {
  page();
  const first = drawHats();
  swapPlainHats("activity");
  drawHats();
  swapPlainHats("automation");
  const hats = drawHats();
  const shapes = shapesByPane(hats);
  expect(shapes.activity).toEqual(new Set(["fox"]));
  expect(shapes.automation).toEqual(new Set(["plain"]));
  expect(shapes.card).toEqual(new Set(["curve"]));
  expect(identity(hats)).toEqual(identity(first));
});

test("the door request swaps, answers in words for a shape no pane wears, a folded pane, an absent pane and the switch turned off", async () => {
  page();
  drawHats();
  const done = await runCommandServerRequest("infinitary.swapPaneHats", ["fox"], noCommands);
  expect(done).toEqual({ ran: true, message: "Done" });
  expect(plainHolder()).toBe("activity");
  expect(shapesByPane(drawHats()).activity).toEqual(new Set(["plain"]));

  const nothing = await runCommandServerRequest("infinitary.swapPaneHats", ["eye"], noCommands);
  expect(nothing).toEqual({
    ran: false,
    message: "No pane of Infinitary wears the eye hat shape",
  });

  document
    .querySelector('[data-side-panel="automation"]')
    ?.setAttribute("data-side-panel-folded", "");
  const folded = await runCommandServerRequest("infinitary.swapPaneHats", ["curve"], noCommands);
  expect(folded).toEqual({
    ran: false,
    message: "Automation is closed, folded or not in this window, so it has no hats to swap",
  });
  expect(plainHolder()).toBe("activity");

  document.querySelector('[data-side-panel="claude-use"]')?.remove();
  const absent = await runCommandServerRequest("infinitary.swapPaneHats", ["bolt"], noCommands);
  expect(absent).toEqual({
    ran: false,
    message: "Inference use is closed, folded or not in this window, so it has no hats to swap",
  });

  useShellStore.setState({ hatsPaneShapes: false });
  const off = await runCommandServerRequest("infinitary.swapPaneHats", ["bolt"], noCommands);
  expect(off).toEqual({
    ran: false,
    message: "Hat shapes for panes are off in Settings, Keyboard",
  });
});

test("with the switch off every word gets Cursorless's own allocation, plain first, and no pane has a shape", () => {
  const off = DEFAULT_HATS;
  useShellStore.setState({ hatsPaneShapes: false });
  applyHats(off);
  page();
  const scan = scanHatLines();
  const hats = placeHats(scan, off, { x: 0, y: 0 });
  scan.release();
  const shapes = shapesByPane(hats);
  for (const set of Object.values(shapes)) expect(set).toEqual(new Set(["plain"]));
});

/** Intent (FORK-1320 review): a pane that holds the plain hats folding gives them back to the card area with each word's letter and colour kept. */
test("when the pane holding the plain hats folds, the card area gets them back with every letter and colour kept", () => {
  page();
  const first = drawHats();
  swapPlainHats("activity");
  const swapped = drawHats();
  document
    .querySelector('[data-side-panel="activity"]')
    ?.setAttribute("data-side-panel-folded", "");
  const folded = drawHats();
  expect(plainHolder()).toBeNull();
  const shapes = shapesByPane(folded);
  expect(shapes.card).toEqual(new Set(["plain"]));
  const kept = identity(swapped);
  for (const word of ["hats", "pane", "swap", "first", "reading", "again"])
    expect(identity(folded)[word], word).toBe(kept[word]);
  expect(identity(first)).toBeDefined();
});

/** Intent (FORK-1320 review): a pane with more words than free letters leaves the rest bare and never borrows another pane's shape. */
test("a pane with more words than free hats leaves the rest bare and wears only its own shape", () => {
  const many = Array.from({ length: 80 }, (_, at) => `w${at}x`).join(" ");
  mount(
    `<section data-side-panel="activity"><p style="margin:0;width:300px">${many}</p></section>`,
  );
  const hats = drawHats();
  expect(hats.length).toBeLessThan(80);
  expect(new Set(hats.map((hat) => shapeOf(hat.style)))).toEqual(new Set(["fox"]));
});
