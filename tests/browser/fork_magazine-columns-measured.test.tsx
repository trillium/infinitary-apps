import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { pageHeight } from "../../src/renderer/src/app/stage/fork_readingRoom";
import { MAXIMIZE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { bodyDrawn, inCardBody, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-1519's approved plan, "Long bands": pieces fit the reading area beside the
 * thread): a piece of two columns fits the screen as drawn, also where its parts' heights alone
 * say it does. Three boxes that stay whole, each over half a screen tall, add up to less than
 * the cut's budget of two screens, yet balanced columns put two of them in one column, which
 * then runs past the screen. The heights are set in pixels from the measured reading area, so
 * the case does not depend on a platform's fonts.
 */

const READING = "Three boxes over half a screen";
const BODY = Array.from(
  { length: 3 },
  (_, at) => `<div class="inf-panel" data-box="${at}"><p>Box ${at}</p></div>`,
).join("");

type Pieces = { columns: string | null; markers: string[]; tallest: number; parts: number };

/** Reads the body's document; it runs in the frame from its source, so it calls nothing outside itself. */
function readPieces(): Pieces {
  const markers = [...document.querySelectorAll("[data-inf-band-break]")];
  const edges = [
    0,
    ...markers.map((marker) => marker.getBoundingClientRect().top + scrollY),
    document.body.getBoundingClientRect().bottom + scrollY,
  ];
  return {
    columns: document.documentElement.getAttribute("data-inf-columns"),
    markers: markers.map((marker) => marker.nextElementSibling?.getAttribute("data-box") ?? ""),
    tallest: Math.max(...edges.slice(1).map((edge, at) => edge - (edges[at] as number))),
    parts: [...document.querySelectorAll("[data-box]")].reduce((sum, box) => {
      const style = getComputedStyle(box);
      return (
        sum +
        box.getBoundingClientRect().height +
        Number.parseFloat(style.marginTop) +
        Number.parseFloat(style.marginBottom)
      );
    }, 0),
  };
}

/** The height of the shown card's reading area with the bars away: what the host sends the frame as `page`. */
function readingArea(): number {
  const frame = document.querySelector(`iframe[title="${READING} body"]`) as HTMLElement;
  return pageHeight(frame.closest("[data-card-body]") as HTMLElement);
}

test("a band its parts' heights pass whole is cut where its two columns, as drawn, run past the screen", async () => {
  const bridge = fakeBridge(await seededHome({ cards: [{ title: READING, body: BODY }] }));
  await page.viewport(1_382, 900);
  await openWindow(bridge);
  await showCard(READING);
  await bodyDrawn(READING);
  const button = page
    .getByRole("button", { name: MAXIMIZE_LABEL, exact: true })
    .query() as HTMLElement;
  button.focus();
  await userEvent.keyboard("{Enter}");
  await stageAtRest();
  await expect.poll(async () => (await inCardBody(READING, readPieces)).columns).toBe("");

  const area = readingArea();
  const height = Math.round(area * 0.56);
  await inCardBody(
    READING,
    (px: number) => {
      for (const box of document.querySelectorAll<HTMLElement>("[data-box]"))
        box.style.height = `${px}px`;
    },
    height,
  );
  await expect.poll(async () => (await inCardBody(READING, readPieces)).markers).toEqual(["2"]);
  const read = await inCardBody(READING, readPieces);
  // The budget, two screens less 48 px each, passes all three boxes: only the measure cuts.
  expect(read.parts, JSON.stringify({ area, read })).toBeLessThanOrEqual(2 * (area - 48));
  expect(2 * height).toBeGreaterThan(area);
  expect(read.tallest, JSON.stringify({ area, read })).toBeLessThanOrEqual(area);
});
