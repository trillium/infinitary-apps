import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { MAXIMIZE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { PHONE_LAYOUT_BELOW_PX } from "../../src/shared/smallestWindow";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { bodyDrawn, cardBodyFrame, inCardBody, showCard, shownEntry, stageAtRest } from "./stack";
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
/** A heading before every paragraph, so a cut that falls on a paragraph meets the heading before it. */
const headed = (count: number, tag: string) =>
  Array.from(
    { length: count },
    (_, at) => `<h3>Part ${at}</h3><p data-${tag}="${at}">${PARAGRAPH} (${at})</p>`,
  ).join("");
/** It stands across the middle of its band, where balancing the two columns would cut it were it not kept whole. */
const PANEL = `<div class="inf-panel" data-panel><p>One panel that must stay whole across the foot of a column. ${PARAGRAPH}</p><p>${PARAGRAPH}</p></div>`;
const BODY =
  `<h2>Plan</h2>${prose(4, "a")}${PANEL}${prose(2, "a")}` +
  `<details data-open open><summary>Open notes</summary><p>${PARAGRAPH}</p></details>` +
  `<details data-closed><summary>Closed notes</summary><p>${PARAGRAPH}</p></details>` +
  `<table data-table><tr><th>Plan</th><th>Ships</th></tr><tr><td>One</td><td>Tuesday</td></tr></table>` +
  `<table data-wide-table><tr>${Array.from({ length: 9 }, (_, at) => `<th>Column ${at}</th>`).join("")}</tr><tr>${Array.from({ length: 9 }, (_, at) => `<td><code>4c7e2a91d05b3f68e1a9c2d7b4f0e6a3c8d1b5f${at}</code></td>`).join("")}</tr></table>` +
  headed(24, "b");
const PREVIEW_BODY = `<style>.page { display: grid; grid-template-columns: 200px 1fr; }</style><div class="page"><nav>Releases</nav><p>Release page</p></div>`;

type Read = {
  marked: string | null;
  columns: string | null;
  lefts: number[];
  columnWidth: number;
  bodyWidth: number;
  panelPieces: number;
  table: { left: number; width: number };
  wide: {
    pageOverflow: number;
    right: number;
    frame: number;
    scrolls: boolean;
    lastCellReached: boolean;
  };
  markers: number;
  tallest: number;
  openBreak: string;
  closedBreak: string;
  afterHeading: number;
  columnPx: number;
  innerWidth: number;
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
  const wideTable = document.querySelector("[data-wide-table]") as HTMLTableElement;
  const lastCell = wideTable.querySelector("tr:last-child td:last-child") as HTMLElement;
  const scrolls = wideTable.scrollWidth > wideTable.clientWidth;
  wideTable.scrollLeft = wideTable.scrollWidth;
  const lastCellReached =
    lastCell.getBoundingClientRect().right <= wideTable.getBoundingClientRect().right + 0.5;
  wideTable.scrollLeft = 0;
  const first = (document.querySelector("p[data-a]") as Element).getBoundingClientRect();
  const markers = [...document.querySelectorAll("[data-inf-band-break]")];
  // The tallest piece of columns: a piece runs from the start, a marker or a spanning table's foot to the
  // next marker, a table's top or the end, so the spanning table is never counted inside one.
  const markerTops = markers.map((marker) => marker.getBoundingClientRect().top + scrollY);
  const spanners = [table, wideTable.getBoundingClientRect()];
  const starts = [0, ...markerTops, ...spanners.map((box) => box.bottom + scrollY)].sort(
    (x, y) => x - y,
  );
  const ends = [
    ...markerTops,
    ...spanners.map((box) => box.top + scrollY),
    body.bottom + scrollY,
  ].sort((x, y) => x - y);
  const pieces = starts.map((start, at) => (ends[at] as number) - start);
  const bodyStyle = getComputedStyle(document.body);
  const breakOf = (selector: string) =>
    getComputedStyle(document.querySelector(selector) as Element).breakInside;
  return {
    openBreak: breakOf("details[data-open]"),
    closedBreak: breakOf("details[data-closed]"),
    afterHeading: markers.filter((marker) =>
      /^H[1-6]$/.test(marker.previousElementSibling?.tagName ?? ""),
    ).length,
    columnPx: Number.parseFloat(bodyStyle.columnWidth),
    innerWidth:
      document.body.clientWidth -
      (Number.parseFloat(bodyStyle.paddingLeft) || 0) -
      (Number.parseFloat(bodyStyle.paddingRight) || 0),
    marked: document.documentElement.getAttribute("data-inf-maximized"),
    columns: document.documentElement.getAttribute("data-inf-columns"),
    lefts,
    columnWidth: first.width,
    bodyWidth: body.width,
    panelPieces: (document.querySelector("[data-panel]") as Element).getClientRects().length,
    table: { left: table.left, width: table.width },
    wide: {
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      right: wideTable.getBoundingClientRect().right,
      frame: document.documentElement.clientWidth,
      scrolls,
      lastCellReached,
    },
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

const readingFrame = () => cardBodyFrame(READING) as HTMLIFrameElement;

/** The height of the shown card's body scroller with the bars away: what the host sends the frame as `page`. */
const readingArea = () => (readingFrame().closest("[data-card-body]") as HTMLElement).clientHeight;

// Opening the window takes up to half of a case's time limit on a hosted Linux runner, so every case
// shares one window. The first case that needs it opens it, not a hook, where expect.poll throws.
let stage: Promise<void> | undefined;
const openOnStage = () => {
  stage ??= (async () => {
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
  })();
  return stage;
};

let maximized: Promise<void> | undefined;
const openMaximized = () => {
  maximized ??= (async () => {
    await openOnStage();
    await maximize();
    await expect.poll(async () => (await inCardBody(READING, readBody)).marked).toBe("reading");
  })();
  return maximized;
};

/**
 * Maximizes the reading card, then returns once its frame, which follows a moment later, has taken
 * `width` and the switch. The switch turns after the width, so the cuts it draws are that width's own.
 */
async function setup(width: number, on: boolean, chatBeside = true): Promise<void> {
  await openMaximized();
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  await page.viewport(width, 900);
  useShellStore.setState({ magazineColumns: on, chatBesideWideCards: chatBeside });
  if (!chatBeside)
    await expect.poll(() => shownEntry()?.querySelector("[data-card-pair]")).toBeNull();
  await expect
    .poll(async () => {
      const frame = await inCardBody(READING, () => ({
        width: window.innerWidth,
        columns: document.documentElement.getAttribute("data-inf-columns"),
      }));
      return { behind: readingFrame().clientWidth - frame.width, columns: frame.columns };
    })
    .toEqual({ behind: 0, columns: on ? "" : null });
}

/** Scrolls the card past the bars' step-aside distance, so the body is read at the page height the columns are cut for. */
async function barsAway(): Promise<void> {
  for (
    let step = 0;
    step < 20 && !document.documentElement.hasAttribute("data-card-bars-away");
    step++
  ) {
    const scroller = readingFrame().closest("[data-card-body]") as HTMLElement;
    scroller.scrollTop += 24;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  await expect.poll(() => document.documentElement.hasAttribute("data-card-bars-away")).toBe(true);
  await stageAtRest();
}

// First, since every later case maximizes the card.
test("a card on the stage keeps its one column with the switch on", async () => {
  await openOnStage();
  expect(
    await inCardBody(READING, () => ({
      columns: document.documentElement.getAttribute("data-inf-columns"),
      count: getComputedStyle(document.body).columnCount,
      markers: document.querySelectorAll("[data-inf-band-break]").length,
    })),
  ).toEqual({ columns: null, count: "auto", markers: 0 });
});

test.each([1_382, 1_100])(
  "a maximized prose card reads in two balanced columns at %i px, in one with the switch off",
  async (width) => {
    await setup(width, true);
    await expect.poll(async () => (await inCardBody(READING, readBody)).markers).toBeGreaterThan(0);
    await barsAway();
    const on = await inCardBody(READING, readBody);
    expect(on.lefts).toHaveLength(2);
    const gap = (on.lefts[1] as number) - (on.lefts[0] as number) - on.columnWidth;
    // The two columns split a fractional width, so the measured gap lands within a pixel of the 48 px column-gap.
    expect(Math.abs(gap - 48)).toBeLessThanOrEqual(1.5);
    expect(on.panelPieces).toBe(1);
    // An open folded section flows on; a closed one stays whole.
    expect.soft(on.openBreak).toBe("auto");
    expect(on.closedBreak).toBe("avoid");
    // A cut never leaves a heading at a piece's foot.
    expect.soft(on.afterHeading).toBe(0);
    // The table keeps today's breakout width but spans both columns: it starts over the first
    // column, ends over the second, and sits centred on the pair.
    const first = on.lefts[0] as number;
    const second = on.lefts[1] as number;
    expect(on.table.left).toBeLessThan(first + on.columnWidth);
    expect(on.table.left + on.table.width).toBeGreaterThan(second);
    const pairCentre = (first + second + on.columnWidth) / 2;
    expect(Math.abs(on.table.left + on.table.width / 2 - pairCentre)).toBeLessThanOrEqual(2);
    // A table wider than the card still scrolls inside its own box across both columns, never past the frame.
    expect(on.wide.pageOverflow).toBe(0);
    expect(on.wide.right).toBeLessThanOrEqual(on.wide.frame);
    expect(on.wide.scrolls, JSON.stringify(on.wide)).toBe(true);
    expect(on.wide.lastCellReached, JSON.stringify(on.wide)).toBe(true);
    // Every piece between two markers fits the reading area.
    expect(on.tallest, JSON.stringify({ area: readingArea(), on })).toBeLessThanOrEqual(
      readingArea(),
    );

    await setup(width, false);
    await expect.poll(async () => (await inCardBody(READING, readBody)).markers).toBe(0);
    expect((await inCardBody(READING, readBody)).lefts).toHaveLength(1);
  },
);

// A thread open beside the card, or Size 150% in the smallest window, leaves such a body.
test("a body too narrow for two columns draws one and drops no hairline into it", async () => {
  let width = 1_100;
  for (;;) {
    await setup(width, true);
    const read = await inCardBody(READING, readBody);
    const spare = read.innerWidth - (2 * read.columnPx + 48);
    if (spare < 0) break;
    // Two columns are cut here, so none cut below is the narrow body's own doing.
    await expect.poll(async () => (await inCardBody(READING, readBody)).markers).toBeGreaterThan(0);
    width -= Math.floor(spare) + 1;
    // Below this the phone layout's one column would hold for another reason.
    expect(
      width,
      "the body narrowed below two columns above the phone layout",
    ).toBeGreaterThanOrEqual(PHONE_LAYOUT_BELOW_PX);
  }
  await expect
    .poll(async () => (await inCardBody(READING, readBody)).markers, {
      message: `markers in one column at ${width}px`,
    })
    .toBe(0);
  const one = await inCardBody(READING, readBody);
  // Still the maximized two-column path, with room for one column only.
  expect(one.columns).toBe("");
  expect(one.marked).toBe("reading");
  expect(one.lefts).toHaveLength(1);
});

test("the chrome's box is a band across both columns only where it reaches the body, and a changed part stays whole", async () => {
  // At 1,600 px the body keeps a margin beside the card mini-map's room at the frame's end, which
  // at 1,382 px leaves the body the frame's whole width.
  // The inset band's 10 px reach assumes side margins, which a body beside the thread column does
  // not keep, so this case measures it without the column.
  await setup(1_600, true, false);
  const chart = await inCardBody(READING, async () => {
    const spacer = document.createElement("div");
    spacer.setAttribute("data-inf-inset", "");
    document.body.prepend(spacer);
    const root = document.documentElement.style;
    const measure = async (width: number) => {
      root.setProperty("--inf-inset-width", `${width}px`);
      root.setProperty("--inf-inset-height", "120px");
      await new Promise((done) => requestAnimationFrame(() => done(null)));
      const style = getComputedStyle(spacer);
      return { span: style.columnSpan, height: Number.parseFloat(style.height) };
    };
    const reaching = await measure(600);
    const clear = await measure(10);
    spacer.remove();
    const part = document.querySelector("p[data-a]") as HTMLElement;
    part.setAttribute("data-inf-changed", "");
    const whole = getComputedStyle(part).breakInside;
    part.removeAttribute("data-inf-changed");
    return { reaching, clear, whole };
  });
  expect(chart.reaching).toEqual({ span: "all", height: 120 });
  expect(chart.clear.height).toBe(0);
  expect(chart.whole).toBe("avoid");
});

// Last, since it leaves the reading card the other cases read.
test("a maximized preview keeps its own layout with the switch on", async () => {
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
