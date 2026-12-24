import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { MAXIMIZE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { bodyDrawn, inCardBody, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-1519's approved plan, part 1): a maximized card whose body
 * reads as prose lays out in two balanced columns while Settings → Appearance →
 * Two columns on wide cards is on, at the captain's 1,382 px window and at
 * 1,100 px; with it off, today's one centered column. A panel stays whole, a
 * table crosses both columns, and a band taller than one screen is cut into
 * screen-high pieces by an empty marker. A preview keeps its own layout.
 */

const READING = "Compare the two release plans";
const PREVIEW = "Preview of the release page";
const PARAGRAPH =
  "I recommend the second plan: it keeps billing and login in one release, so people sign in once and see one set of changes, and the support team answers one question instead of two.";
const prose = (count: number, tag: string) =>
  Array.from({ length: count }, (_, at) => `<p data-${tag}="${at}">${PARAGRAPH} (${at})</p>`).join(
    "",
  );
const BODY =
  `<h2>Plan</h2>${prose(6, "a")}` +
  `<div class="inf-panel" data-panel><p>One panel that must stay whole across the foot of a column. ${PARAGRAPH}</p><p>${PARAGRAPH}</p></div>` +
  `<table data-table><tr><th>Plan</th><th>Ships</th></tr><tr><td>One</td><td>Tuesday</td></tr></table>` +
  prose(40, "b");
const PREVIEW_BODY = `<style>.page { display: grid; grid-template-columns: 200px 1fr; }</style><div class="page"><nav>Releases</nav><p>Release page</p></div>`;

type Read = {
  marked: string | null;
  columns: string | null;
  lefts: number[];
  columnWidth: number;
  bodyWidth: number;
  panelPieces: number;
  table: { left: number; width: number };
  markers: number;
  tallest: number;
};

/** Reads the body's document; it runs in the frame from its source, so it calls nothing outside itself. */
function readBody(): Read {
  const lefts = [
    ...new Set(
      [...document.querySelectorAll("p[data-a], p[data-b]")].flatMap((paragraph) =>
        [...paragraph.getClientRects()].map((rect) => Math.round(rect.left)),
      ),
    ),
  ].sort((a, b) => a - b);
  const body = document.body.getBoundingClientRect();
  const table = (document.querySelector("[data-table]") as Element).getBoundingClientRect();
  const first = (document.querySelector("p[data-a]") as Element).getBoundingClientRect();
  const markers = [...document.querySelectorAll("[data-inf-band-break]")];
  // The tallest piece of columns: a piece runs from the start, a marker or the table's foot to the
  // next marker, the table's top or the end, so the spanning table is never counted inside one.
  const markerTops = markers.map((marker) => marker.getBoundingClientRect().top + scrollY);
  const tableTop = table.top + scrollY;
  const starts = [0, ...markerTops, table.bottom + scrollY].sort((x, y) => x - y);
  const ends = [...markerTops, tableTop, body.bottom + scrollY].sort((x, y) => x - y);
  const pieces = starts.map((start, at) => (ends[at] as number) - start);
  return {
    marked: document.documentElement.getAttribute("data-inf-maximized"),
    columns: document.documentElement.getAttribute("data-inf-columns"),
    lefts,
    columnWidth: first.width,
    bodyWidth: body.width,
    panelPieces: (document.querySelector("[data-panel]") as Element).getClientRects().length,
    table: { left: table.left, width: table.width },
    markers: markers.length,
    tallest: Math.max(...pieces),
  };
}

async function maximize(): Promise<void> {
  const button = page
    .getByRole("button", { name: MAXIMIZE_LABEL, exact: true })
    .query() as HTMLElement;
  button.focus();
  await userEvent.keyboard("{Enter}");
  await stageAtRest();
  await expect
    .poll(() => document.querySelector("[data-card-layer][data-card-maximized]") !== null)
    .toBe(true);
}

/** The height of the shown card's body scroller: what the host sends the frame as `page`. */
function readingArea(): number {
  const frame = document.querySelector(`iframe[title="${READING} body"]`) as HTMLElement;
  return (frame.closest("[data-card-body]") as HTMLElement).clientHeight;
}

async function open(): Promise<void> {
  const bridge = fakeBridge(
    await seededHome({
      cards: [
        { title: READING, body: BODY },
        { title: PREVIEW, body: PREVIEW_BODY },
      ],
    }),
  );
  await page.viewport(1_382, 900);
  await openWindow(bridge);
  await showCard(READING);
  await bodyDrawn(READING);
  await maximize();
  await expect.poll(async () => (await inCardBody(READING, readBody)).marked).toBe("reading");
}

async function setup(width: number, on: boolean): Promise<void> {
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.setState({ magazineColumns: on });
  await page.viewport(width, 900);
}

test("a maximized prose card reads in two balanced columns at 1,382 and 1,100 px, in one with the switch off, and a preview keeps its layout", async () => {
  await open();
  for (const width of [1_382, 1_100]) {
    await setup(width, true);
    await expect.poll(async () => (await inCardBody(READING, readBody)).columns).toBe("");
    await expect.poll(async () => (await inCardBody(READING, readBody)).markers).toBeGreaterThan(0);
    const on = await inCardBody(READING, readBody);
    expect(on.lefts).toHaveLength(2);
    const gap = (on.lefts[1] as number) - (on.lefts[0] as number) - on.columnWidth;
    expect(Math.round(gap)).toBe(48);
    expect(on.panelPieces).toBe(1);
    // The table keeps today's breakout width but spans both columns: it starts over the first
    // column, ends over the second, and sits centred on the pair.
    const first = on.lefts[0] as number;
    const second = on.lefts[1] as number;
    expect(on.table.left).toBeLessThan(first + on.columnWidth);
    expect(on.table.left + on.table.width).toBeGreaterThan(second);
    const pairCentre = (first + second + on.columnWidth) / 2;
    expect(Math.abs(on.table.left + on.table.width / 2 - pairCentre)).toBeLessThanOrEqual(2);
    // Every piece between two markers fits the reading area.
    expect(on.tallest, JSON.stringify({ area: readingArea(), on })).toBeLessThanOrEqual(
      readingArea(),
    );

    await setup(width, false);
    await expect.poll(async () => (await inCardBody(READING, readBody)).columns).toBe(null);
    const off = await inCardBody(READING, readBody);
    expect(off.lefts).toHaveLength(1);
    expect(off.markers).toBe(0);
  }

  await setup(1_382, true);
  await showCard(PREVIEW);
  await bodyDrawn(PREVIEW);
  await maximize();
  await expect
    .poll(async () =>
      inCardBody(PREVIEW, () => document.documentElement.getAttribute("data-inf-maximized")),
    )
    .toBe("preview");
  expect(await inCardBody(PREVIEW, () => getComputedStyle(document.body).columnCount)).toBe("auto");
});
