import { DEFAULT_HATS, HATS_LINE_HEIGHT_MARK } from "@shared/hats";
import type { Appearance } from "@shared/preferences";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import { answerStack, shownEntry } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Intent: FORK-910, the captain's "a line height toggle inside Infinitary to
 * make it so that the hats sit outside of the text" (docs/hats.md, "Line
 * height for hats"). On by default, the window's lines are spaced so a hat
 * over a word on a wrapped line sits clear of the letters of the line above;
 * off, hidden hats and Cursorless off give the window its own spacing back.
 * A card's title is set tight, so it is where the line above is closest; the
 * message box sizes itself to its draft in pixels, so it is where a change of
 * spacing could cut a line off.
 */

const TITLE =
  "Choose which of the three export files the quarterly report keeps, and which ones the reviewers may delete before the Monday meeting starts";

/** The rectangle of each word of `element`'s text, the text box a hat sits on. */
function wordBoxes(element: Element): DOMRect[] {
  const boxes: DOMRect[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (const word of (node.textContent ?? "").matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      boxes.push(range.getBoundingClientRect());
    }
  }
  return boxes;
}

/** The title as the shown card's head draws it. */
function cardTitle(): HTMLElement {
  const found = [...(shownEntry()?.querySelectorAll<HTMLElement>("*") ?? [])].filter(
    (el) => el.textContent === TITLE,
  );
  const innermost = found.find((el) => !found.some((other) => other !== el && el.contains(other)));
  if (!innermost) throw new Error("The shown card draws no title");
  return innermost;
}

/**
 * For each hat over a word of the title's second or later line, how far its
 * top sits below the bottom of the line above's letters: negative is a hat
 * over the line above.
 */
function clearances(title: HTMLElement): { word: string; line: number; gap: number }[] {
  const boxes = wordBoxes(title);
  const lineTops = [...new Set(boxes.map((box) => Math.round(box.top)))].sort((a, b) => a - b);
  const result: { word: string; line: number; gap: number }[] = [];
  for (const hat of document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")) {
    const at = hat.getBoundingClientRect();
    const middle = at.left + at.width / 2;
    const below = boxes
      .filter((box) => box.left <= middle && middle <= box.right && box.top >= at.bottom - 1)
      .sort((a, b) => a.top - b.top)[0];
    // A hat over a word of the title sits right above it, never a line or more up.
    if (!below || below.top - at.bottom > below.height) continue;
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

/** Four lines, under the message box's cap, so the box grows to hold each of them. */
const DRAFT = [
  "Please gather the quarterly figures,",
  "then bring the glossary up to date,",
  "keep the jumpy paragraphs apart,",
  "and copy every heading into the index.",
].join("\n");

function draftBox(): HTMLTextAreaElement {
  const box = messageBox();
  if (!box) throw new Error("The window draws no message box");
  return box;
}

/**
 * How many of the draft's lines wear a hat: a hat over a word of a line names
 * that word, lies across the box, and sits in the top of that line's box,
 * above its letters, so its bottom is within half a line of the line box's top.
 */
function draftLinesWithHats(): number {
  const box = draftBox();
  const edges = box.getBoundingClientRect();
  const style = getComputedStyle(box);
  const line = Number.parseFloat(style.lineHeight);
  const first = edges.top + Number.parseFloat(style.paddingTop) - box.scrollTop;
  const hats = [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")]
    .map((hat) => ({ word: hat.dataset.hatWord ?? "", at: hat.getBoundingClientRect() }))
    .filter(({ at }) => {
      const middle = at.left + at.width / 2;
      return edges.left <= middle && middle <= edges.right;
    });
  return DRAFT.split("\n").filter((text, index) => {
    const top = first + index * line;
    const words = new Set(text.match(/[\p{L}\p{N}]+/gu));
    return hats.some(({ word, at }) => words.has(word) && Math.abs(at.bottom - top) < line / 2);
  }).length;
}

const spaced = () => document.documentElement.hasAttribute(HATS_LINE_HEIGHT_MARK);
const titleLineHeight = () => Number.parseFloat(getComputedStyle(cardTitle()).lineHeight);

test("hats sit clear of the line above while the line height for hats is on, and the window's own spacing returns when it is off", async () => {
  const home = subscribed(await seededHome({ title: TITLE }));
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

  // Section: with the setting on, as a fresh install has it, every hat on the
  // title's wrapped lines sits below the letters of the line above.
  expect(saved.hatsLineHeight).toBeUndefined();
  await expect.poll(spaced).toBe(true);
  await expect.poll(() => clearances(cardTitle()).length).toBeGreaterThan(0);
  const placed = clearances(cardTitle());
  expect(placed.filter((each) => each.gap < 0)).toEqual([]);
  const roomy = titleLineHeight();

  // Section: the window command turns it off and on, each turn saved, and the
  // title takes the window's own, tighter spacing while it is off.
  bridge.push("inf:keyboard:command", { command: "hats.line-height" });
  await expect.poll(() => saved.hatsLineHeight).toBe(false);
  await expect.poll(spaced).toBe(false);
  const own = titleLineHeight();
  expect(own).toBeLessThan(roomy);
  bridge.push("inf:keyboard:command", { command: "hats.line-height" });
  await expect.poll(() => saved.hatsLineHeight).toBe(true);
  await expect.poll(spaced).toBe(true);
  expect(titleLineHeight()).toBe(roomy);

  // Section: the message box measures its draft again as the spacing turns on
  // and off, so a draft written while it is off shows every line once it is
  // on, and the box gives the room back when it turns off again.
  bridge.push("inf:keyboard:command", { command: "hats.line-height" });
  await expect.poll(spaced).toBe(false);
  await userEvent.fill(messageBoxLocator(), DRAFT);
  await expect.poll(() => draftBox().value).toBe(DRAFT);
  const tight = draftBox().getBoundingClientRect().height;
  bridge.push("inf:keyboard:command", { command: "hats.line-height" });
  await expect.poll(spaced).toBe(true);
  await expect.poll(() => draftBox().getBoundingClientRect().height).toBeGreaterThan(tight);
  expect(draftBox().scrollHeight).toBeLessThanOrEqual(draftBox().clientHeight);
  // Once the box has refit, each line of the draft wears a hat.
  await expect.poll(draftLinesWithHats).toBe(DRAFT.split("\n").length);
  // A bigger hat spaces the lines further apart: the box grows again, and each line still wears a hat.
  const roomyBox = draftBox().getBoundingClientRect().height;
  bridge.push("inf:settings:hats", { ...DEFAULT_HATS, sizeAdjustment: 100 });
  await expect.poll(() => draftBox().getBoundingClientRect().height).toBeGreaterThan(roomyBox);
  await expect.poll(draftLinesWithHats).toBe(DRAFT.split("\n").length);
  bridge.push("inf:settings:hats", DEFAULT_HATS);
  await expect.poll(() => draftBox().getBoundingClientRect().height).toBe(roomyBox);
  bridge.push("inf:keyboard:command", { command: "hats.line-height" });
  await expect.poll(spaced).toBe(false);
  await expect.poll(() => draftBox().getBoundingClientRect().height).toBe(tight);
  bridge.push("inf:keyboard:command", { command: "hats.line-height" });
  await expect.poll(spaced).toBe(true);
  await userEvent.clear(messageBoxLocator());

  // Section: hidden hats and Cursorless off give the window its own spacing back.
  bridge.push("inf:keyboard:command", { command: "hats.toggle" });
  await expect.poll(spaced).toBe(false);
  expect(titleLineHeight()).toBe(own);
  bridge.push("inf:keyboard:command", { command: "hats.toggle" });
  await expect.poll(spaced).toBe(true);
  bridge.push("inf:settings:hats", { ...DEFAULT_HATS, enabled: false });
  await expect.poll(spaced).toBe(false);
  expect(titleLineHeight()).toBe(own);
  bridge.push("inf:settings:hats", DEFAULT_HATS);
  await expect.poll(spaced).toBe(true);

  // Section: Settings → Keyboard's switch turns it off and on from the keyboard.
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: m.panelSettingsKeyboard(), exact: true }));
  const toggle = page.getByRole("switch", {
    name: m.settingsKeyboardCursorlessLineHeight(),
    exact: true,
  });
  await expect.element(toggle).toBeChecked();
  toggle.element().focus();
  await userEvent.keyboard(" ");
  await expect.element(toggle).not.toBeChecked();
  await expect.poll(() => saved.hatsLineHeight).toBe(false);
  await expect.poll(spaced).toBe(false);
  await userEvent.keyboard(" ");
  await expect.element(toggle).toBeChecked();
  await expect.poll(() => saved.hatsLineHeight).toBe(true);
  await expect.poll(spaced).toBe(true);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
