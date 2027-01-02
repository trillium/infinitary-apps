import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { MAXIMIZE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { latestPlacement } from "../../src/renderer/src/hats/hatAllocator";
import { rescanHats } from "../../src/renderer/src/hats/hatsState";
import type { WindowEditor } from "../../src/renderer/src/hats/windowEditor";
import { fakeBridge } from "./bridge";
import { selected } from "./cardVisual";
import { command, copyAndFlash, noCommands, takeHatTarget } from "./cursorlessDoorKit";
import { seededHome } from "./freshHome";
import { bodyDrawn, cardBodyFrame, inCardBody, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-1976, filed from the review of FORK-1411): on a maximized card
 * drawn in two columns, a range or a pair over several lines of one column
 * reads, copies and flashes the lines a take of it selects, never the other
 * column's lines drawn at the same heights. The real window draws the card,
 * its body's own bridge reads the lines and the engine runs the commands.
 */

const TITLE = "Plan the release week";
/** The first column: one aside in brackets over its three paragraphs. */
const LEFT = ["(Billing ships on Monday.", "Login follows on Tuesday.", "Export closes the week.)"];
/** The second column, whose marks each hold a closing bracket, drawn level with the first. */
const RIGHT = [
  "a) Support reads the notes.",
  "b) Sales tells customers.",
  "c) Design checks pages.",
];
const BODY = [...LEFT, ...RIGHT].map((text) => `<p>${text}</p>`).join("");

type Box = { left: number; top: number; right: number; bottom: number };
const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Where each paragraph's words are drawn, in the window's pixels. */
async function paragraphs(): Promise<Box[]> {
  const boxes = await inCardBody(TITLE, () =>
    [...document.querySelectorAll("p")].map((paragraph) => {
      const words = document.createRange();
      words.selectNodeContents(paragraph);
      const { left, top, right, bottom } = words.getBoundingClientRect();
      return { left, top, right, bottom };
    }),
  );
  const frame = cardBodyFrame(TITLE) as HTMLIFrameElement;
  const rect = frame.getBoundingClientRect();
  const scale = rect.width / frame.clientWidth;
  return boxes.map((box) => ({
    left: rect.left + box.left * scale,
    top: rect.top + box.top * scale,
    right: rect.left + box.right * scale,
    bottom: rect.top + box.bottom * scale,
  }));
}

/** Opens the card and maximizes it until its six paragraphs stand as three rows of two columns. */
async function openTwoColumns(): Promise<void> {
  await page.viewport(1_382, 900);
  await openWindow(fakeBridge(await seededHome({ cards: [{ title: TITLE, body: BODY }] })));
  await showCard(TITLE);
  await bodyDrawn(TITLE);
  const maximize = page.getByRole("button", { name: MAXIMIZE_LABEL, exact: true });
  (maximize.query() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(async () => {
      const drawn = await paragraphs();
      return LEFT.map((_, row) => {
        const [left, right] = [drawn[row] as Box, drawn[row + LEFT.length] as Box];
        return left.right < right.left && Math.abs(left.top - right.top) < 1;
      });
    })
    .toEqual([true, true, true]);
  await stageAtRest();
}

/** The hat the overlay draws on a word of the card's body, as a Cursorless mark. */
async function hatInBody(word: string) {
  const find = () =>
    latestPlacement()?.hats.find(({ token }) => {
      const line = (token.editor as WindowEditor).lines?.[token.range.start.line];
      return token.text === word && line?.inFrame?.frame === cardBodyFrame(TITLE);
    });
  await expect
    .poll(async () => {
      await rescanHats(false);
      return find() !== undefined;
    })
    .toBe(true);
  const hat = find();
  return takeHatTarget(hat && { style: hat.hatStyle, grapheme: hat.grapheme });
}

/** The words a take of the target selects in the card's page, line by line. */
async function taken(target: Record<string, unknown>): Promise<string[]> {
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "setSelection", target })],
    noCommands,
  );
  expect(answer).toMatchObject({ ran: true, message: "Done" });
  await expect.poll(() => selected(TITLE)).not.toBe("");
  const words = (await selected(TITLE)).split("\n").filter((line) => line !== "");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => selected(TITLE)).toBe("");
  return words;
}

async function flashedOnLeftAlone(flashed: readonly Box[]): Promise<void> {
  const drawn = await paragraphs();
  const on = (box: Box) => drawn.flatMap((words, at) => (overlaps(box, words) ? [at] : []));
  expect.soft(flashed.map(on)).toEqual([[0], [1], [2]]);
}

test("a range and a pair down one column of a two-column card copy, flash and take that column alone", async () => {
  await openTwoColumns();

  const range = {
    type: "range",
    anchor: await hatInBody("Billing"),
    active: await hatInBody("Export"),
    excludeAnchor: false,
    excludeActive: false,
  };
  const words = ["Billing ships on Monday.", "Login follows on Tuesday.", "Export"];
  const down = await copyAndFlash(range);
  expect.soft(down.copied).toEqual([words.join("\n")]);
  await flashedOnLeftAlone(down.flashed);
  expect.soft(await taken(range)).toEqual(words);

  const pair = {
    ...(await hatInBody("Login")),
    modifiers: [
      { type: "containingScope", scopeType: { type: "surroundingPair", delimiter: "parentheses" } },
    ],
  };
  const aside = await copyAndFlash(pair);
  expect.soft(aside.copied).toEqual([LEFT.join("\n")]);
  await flashedOnLeftAlone(aside.flashed);
  expect.soft(await taken(pair)).toEqual(LEFT);
});
