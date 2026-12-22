import type { InvokeResponse } from "@shared/ipc";
import { SMALLEST_WINDOW } from "@shared/smallestWindow";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { intersects, type Rect, within } from "./layout";
import { answerStack, stageAtRest } from "./stack";
import { openWindow } from "./window";

// Source: the defect that a resting card list with many waiting cards, or
// with its put-aside fold open, grew taller than the room the stage gives a
// card: the pager drew over its last rows and its head ran under the top bar,
// in the smallest window and in a phone's browser. The goal is that the list
// stays in that room and scrolls its rows and put-aside rows instead.
// Source too: the defect that Tab reached the list's "N put aside" line and
// its put-aside rows with no focus ring, against docs/keyboard.md, "Seeing
// where focus is". The goal is the design system's ring on both, drawn
// inside the control's own edge, so the put-aside rows' scroller never cuts it.
// Source too: the defect that Tab to the list's waiting rows (its listbox)
// drew the outer ring, which the list's surface cut at both sides and at its
// rounded foot. The goal is the ring drawn whole, inside the rows' own edge.
// Source too: the defect that the folded put-aside line, and the last
// put-aside row with the fold open, drew the inset ring with square bottom
// corners, which the surface's rounded foot cut. The goal is both corners
// following the foot, so the ring is drawn whole.
const WAITING = [
  { title: "Approve the outline for the setup guide", task: "Write the setup guide" },
  { title: "Which payment methods should the first release take?" },
  { title: "Choose the regions the store listing ships to", task: "Plan the store listing" },
  { title: "Review the release notes draft" },
  { title: "Pick the docs site's landing page layout" },
  { title: "Approve the onboarding flow's second step", task: "Plan the onboarding flow" },
  { title: "Which sign-in page wording should ship?" },
  { title: "Approve the pricing page before it goes live" },
  { title: "Which crash reports should the first patch fix?", task: "Plan the first patch" },
  { title: "Review the accessibility pass on Settings" },
  { title: "Choose a name for the beta channel" },
  { title: "Approve the migration plan for saved drafts", task: "Move saved drafts" },
  { title: "Which languages should the first release include?" },
  { title: "Review the support page's answers" },
];
const ASIDE = [
  { title: "Choose which regions the first release ships to before the store listing goes live" },
  { title: "Review the screenshots for the store listing", task: "Plan the store listing" },
  { title: "Approve the press kit wording" },
  { title: "Which beta testers get the first build?", task: "Run the beta" },
  { title: "Review the welcome email's subject line" },
  { title: "Choose the icon for the phone app" },
  { title: "Approve the terms of service changes", task: "Update the terms" },
  { title: "Which feedback form fields are required?" },
];
/** A phone's browser page, as the web view's phone checks size it. */
const PHONE = { width: 402, height: 874 } as const;

const boxOf = (selector: string): Rect => {
  const found = document.querySelector(selector);
  if (!found) throw new Error(`Nothing on the page matches ${selector}`);
  const { x, y, width, height } = found.getBoundingClientRect();
  return { x, y, width, height };
};

const LIST = "[data-card-list-resting]";
const SURFACE = `${LIST} > div`;
const ROWS = `${LIST} [data-card-list-rows]`;
const ASIDE_ROWS = `${LIST} [data-card-list-aside-rows]`;
const ENVELOPE = "[data-card-layer] [data-card-envelope]";

const rowCount = () => document.querySelectorAll(`${LIST} [role="option"]`).length;
const asideCount = () => document.querySelectorAll(`${LIST} [data-list-aside-row]`).length;

/**
 * The list in the card's room: inside the envelope the stack centres an
 * entry in, clear of the pager under it and the top bar over it, with its
 * waiting rows and put-aside rows each scrolling to their last row in sight.
 * Eight put-aside rows outgrow their share of the room at both sizes, so
 * the put-aside rows scroll and still leave a whole waiting row in sight.
 */
async function expectInRoom(size: string) {
  await stageAtRest();
  const surface = boxOf(SURFACE);
  expect(within(surface, boxOf(ENVELOPE)), `${size}: the list inside the card's room`).toEqual([]);
  expect(intersects(surface, boxOf("[data-card-layer] [data-card-pager-lane]")), size).toBe(false);
  expect(intersects(surface, boxOf("[data-topbar]")), size).toBe(false);

  const rows = document.querySelector<HTMLElement>(ROWS) as HTMLElement;
  const firstRow = `${LIST} [role="option"]:first-child`;
  expect(within(boxOf(firstRow), boxOf(ROWS)), `${size}: a whole waiting row`).toEqual([]);
  expect(rows.scrollHeight, `${size}: the waiting rows scroll`).toBeGreaterThan(rows.clientHeight);
  rows.scrollTop = rows.scrollHeight;
  const lastRow = `${LIST} [role="option"]:last-child`;
  expect(within(boxOf(lastRow), boxOf(ROWS)), `${size}: the last waiting row`).toEqual([]);

  // At least one whole put-aside row shows under the fold's line, and the last comes into sight.
  expect(within(boxOf(`${ASIDE_ROWS} > :first-child`), boxOf(ASIDE_ROWS)), size).toEqual([]);
  const asideRows = document.querySelector<HTMLElement>(ASIDE_ROWS) as HTMLElement;
  expect(asideRows.scrollHeight, `${size}: the put-aside rows scroll`).toBeGreaterThan(
    asideRows.clientHeight,
  );
  asideRows.scrollTop = asideRows.scrollHeight;
  expect(within(boxOf(`${ASIDE_ROWS} > :last-child`), boxOf(ASIDE_ROWS)), size).toEqual([]);
  expect(within(boxOf(`${ASIDE_ROWS} > :last-child`), surface), size).toEqual([]);
  rows.scrollTop = 0;
  asideRows.scrollTop = 0;
}

const FOLD = `${LIST} [data-card-list-aside] > [aria-expanded]`;
const listbox = () => document.querySelector<HTMLElement>(`${LIST} [role="listbox"]`);

/** The design system's inset ring as the window resolves it, the token's own value. */
function insetRing(): string {
  const probe = document.createElement("div");
  probe.style.boxShadow = "var(--focus-ring-inset)";
  listbox()?.append(probe);
  const ring = getComputedStyle(probe).boxShadow;
  probe.remove();
  return ring;
}

/** What the keyboard rests on, whether it shows as keyboard focus, and the ring it draws. */
function focused() {
  const element = document.activeElement as HTMLElement;
  return {
    element,
    visible: element.matches(":focus-visible"),
    ring: getComputedStyle(element).boxShadow,
  };
}

/** Tab from the head's minus: the next stop is the waiting rows, which draw the inset ring. */
async function expectRowsRingByTab(size: string) {
  document.querySelector<HTMLElement>(`${LIST} [data-card-list-put-all-aside]`)?.focus();
  await userEvent.tab();
  const rows = focused();
  expect(rows.element, `${size}: Tab from the head's minus reaches the waiting rows`).toBe(
    listbox(),
  );
  expect(rows.visible, size).toBe(true);
  expect(rows.ring, `${size}: the waiting rows' ring`).toBe(insetRing());
}

/**
 * Tab from the head's minus to the waiting rows, on to the opened put-aside
 * line, then through every put-aside row to the last: each draws the inset
 * ring, unfaded, and the scroller brings the focused row wholly inside its edge.
 */
async function expectRingsByTab(size: string) {
  const ring = insetRing();
  expect(ring, "the window resolves the inset ring").toContain("inset");
  await expectRowsRingByTab(size);
  await userEvent.tab();
  const line = focused();
  expect(line.element, `${size}: Tab reaches the put-aside line`).toBe(
    document.querySelector(FOLD),
  );
  expect(line.visible, size).toBe(true);
  expect(line.ring, `${size}: the put-aside line's ring`).toBe(ring);

  const rows = [...document.querySelectorAll<HTMLElement>(`${LIST} [data-list-aside-row]`)];
  const shelf = document.querySelector<HTMLElement>(ASIDE_ROWS) as HTMLElement;
  for (const [index, row] of rows.entries()) {
    await userEvent.tab();
    const now = focused();
    expect(now.element, `${size}: Tab reaches put-aside row ${index + 1}`).toBe(row);
    expect(now.visible, size).toBe(true);
    expect(now.ring, `${size}: put-aside row ${index + 1}'s ring`).toBe(ring);
    // A row faded as a whole would fade its ring with it.
    expect(getComputedStyle(row).opacity, `${size}: row ${index + 1}'s ring at full strength`).toBe(
      "1",
    );
    // Focus scrolls the row into the scroller as part of the focus step itself.
    expect(
      within(boxOf(`${ASIDE_ROWS} > :nth-child(${index + 1})`), boxOf(ASIDE_ROWS)),
      size,
    ).toEqual([]);
  }
  expect(shelf.scrollTop, `${size}: the scroller scrolled to the last row`).toBeGreaterThan(0);
  // The scroller stops at a whole pixel, so a row of fractional height, as
  // at a phone's width, can end a fraction of a pixel past its foot.
  expectFollowsFoot(rows.at(-1) as HTMLElement, `${size}: the last put-aside row`, 0);
  shelf.scrollTop = 0;
}

/** Tab from the head's minus through the waiting rows to the folded put-aside line, which ends the surface. */
async function expectFoldedLineRing(size: string) {
  await expectRowsRingByTab(size);
  await userEvent.tab();
  expect(document.querySelector(FOLD)?.getAttribute("aria-expanded")).toBe("false");
  const line = focused();
  expect(line.element, `${size}: Tab reaches the folded put-aside line`).toBe(
    document.querySelector(FOLD),
  );
  expect(line.visible, size).toBe(true);
  expect(line.ring, `${size}: the folded put-aside line's ring`).toBe(insetRing());
  expectFollowsFoot(line.element, `${size}: the folded put-aside line`);
}

/**
 * A part that ends the surface: its box meets the surface's inner foot and
 * left side, and reaches to the right as far as what holds it lets it - the
 * surface's inner side, or a scrollbar a platform draws beside the put-aside
 * rows, as Linux does. Its own bottom corners take the surface's inner
 * radius, so its inset ring is drawn along the curve the surface clips to
 * instead of being cut by it.
 */
function expectFollowsFoot(part: HTMLElement, what: string, footDigits = 1) {
  const surface = document.querySelector<HTMLElement>(SURFACE) as HTMLElement;
  const edge = getComputedStyle(surface);
  const border = Number.parseFloat(edge.borderBottomWidth);
  const outer = surface.getBoundingClientRect();
  const inner = part.getBoundingClientRect();
  const holder = part.parentElement as HTMLElement;
  const holderRight = holder.getBoundingClientRect().left + holder.clientLeft + holder.clientWidth;
  expect(inner.bottom, `${what}, at the surface's inner foot`).toBeCloseTo(
    outer.bottom - border,
    footDigits,
  );
  expect(inner.left, what).toBeCloseTo(outer.left + Number.parseFloat(edge.borderLeftWidth), 1);
  expect(inner.right, what).toBeCloseTo(holderRight, 1);
  const footRadius = `${Number.parseFloat(edge.borderBottomLeftRadius) - border}px`;
  const corners = getComputedStyle(part);
  expect(corners.borderBottomLeftRadius, `${what}, its foot following the surface's`).toBe(
    footRadius,
  );
  expect(corners.borderBottomRightRadius, what).toBe(footRadius);
}

/** With nothing put aside, the waiting rows end the surface and their ring follows its foot. */
async function expectRowsRingFollowsFoot(size: string) {
  await expectRowsRingByTab(size);
  expectFollowsFoot(listbox() as HTMLElement, `${size}: the waiting rows`);
}

test("a long card list with its put-aside fold open stays in the card's room, scrolls, and rings its waiting rows, put-aside line and put-aside rows whole under Tab", async () => {
  await page.viewport(SMALLEST_WINDOW.width, SMALLEST_WINDOW.height);
  const seeded = subscribed(await seededHome({ waiting: WAITING, aside: ASIDE }));
  const prefs = seeded["inf:shell:preferences"] as InvokeResponse<"inf:shell:preferences">;
  const home = {
    ...seeded,
    "inf:shell:preferences": {
      ...prefs,
      appearance: { ...prefs.appearance, cardView: "list" as const },
    },
  };
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  await openWindow(bridge);
  await expect.poll(rowCount).toBe(WAITING.length);
  await stageAtRest();

  // Section: Tab rings the waiting rows, then the folded put-aside line at the surface's foot; Enter opens it, and the keyboard stays on it, ringed.
  await expectFoldedLineRing("the smallest window");
  await userEvent.keyboard("{Enter}");
  await expect.poll(asideCount).toBe(ASIDE.length);
  expect(focused().element).toBe(document.querySelector(FOLD));
  expect(focused().ring).toBe(insetRing());

  await expectInRoom("the smallest window");
  await expectRingsByTab("the smallest window");

  // The same list in a phone's browser, where each row takes two lines or more.
  await page.viewport(PHONE.width, PHONE.height);
  await expect.poll(() => innerWidth).toBe(PHONE.width);
  await expectInRoom("a phone's width");
  await expectRingsByTab("a phone's width");

  // Section: Enter folds the put-aside rows again, and the folded line's ring follows the foot at a phone's width too.
  document.querySelector<HTMLElement>(FOLD)?.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(asideCount).toBe(0);
  await stageAtRest();
  await expectFoldedLineRing("a phone's width");

  // Section: once the core's stack holds no put-aside card, the fold leaves
  // and the waiting rows' ring follows the surface's rounded foot.
  const cards = home["inf:cards:list"];
  if (!Array.isArray(cards)) throw new Error("The seeded home read no cards");
  bridge.push(
    "inf:cards",
    cards.filter((card) => card.minimized !== true),
  );
  await expect.poll(() => document.querySelector(`${LIST} [data-card-list-aside]`)).toBeNull();
  await stageAtRest();
  await expectRowsRingFollowsFoot("a phone's width, nothing put aside");
  await page.viewport(SMALLEST_WINDOW.width, SMALLEST_WINDOW.height);
  await expect.poll(() => innerWidth).toBe(SMALLEST_WINDOW.width);
  await stageAtRest();
  await expectRowsRingFollowsFoot("the smallest window, nothing put aside");

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});

/**
 * The Waiting on you list on a laptop's window (the captain's screenshot of
 * "on my new macbook this UI is bugged out"): its surface, the put-aside
 * line included, keeps within the stage's room, so the pager under it is
 * never drawn over the list, folded or open; and a first mate card put
 * aside and folded draws no row, so it widens no key column. Once drawn,
 * its row's projects and First mate stay whole and every row's key and
 * title line up (#311).
 */

const LAPTOP_WAITING = [
  "Approve the outline for the setup guide",
  "Which payment methods should the first release take?",
  "Ship the rate limit fix today?",
  "Publish the search speed measurements?",
  "Pick the release window",
  "Compare the two launch plans",
  "Merge the login timeout fix?",
  "Renew the signing certificate this month?",
  "Choose a name for the new panel",
  "Move the nightly backup to 2 AM?",
  "Turn on the weekly report?",
  "Keep the old export format?",
];
const LAPTOP_ASIDE = ["Rename the settings rows?", "Drop the beta flag?"];
const FIRSTMATE = "Which project should the font fix land in";

/**
 * A 14-inch laptop's window, short of the 864 px page that keeps the stage's
 * full air: the stage gives a card 520 px, under the list's own 528 px cap.
 */
const LAPTOP = { width: 1200, height: 864 } as const;

const list = () => document.querySelector<HTMLElement>("[data-card-list-resting]");
const pagerLane = () => document.querySelector<HTMLElement>("[data-card-pager-lane]");
const asideLine = () =>
  document.querySelector<HTMLButtonElement>(
    "[data-card-list-resting] [data-card-list-aside] > button",
  );
const keyCells = () => [
  ...document.querySelectorAll<HTMLElement>("[data-card-list-resting] [data-list-row-key]"),
];
const firstmateKey = () =>
  document
    .querySelector('[data-card-list-resting] [data-list-aside-row="room-firstmate"]')
    ?.querySelector<HTMLElement>("[data-list-row-key]");

/** How far the list's surface reaches over the pager's lane under it, in px; 0 when it ends above it. */
function overPager(): number {
  const surface = list()?.getBoundingClientRect();
  const lane = pagerLane()?.getBoundingClientRect();
  if (!surface || !lane) throw new Error("The window drew no resting list or no pager");
  return Math.max(0, surface.bottom - lane.top);
}

/** The key column's width as each drawn row lays it out. */
const keyWidths = () => keyCells().map((cell) => Math.round(cell.getBoundingClientRect().width));

test("the card list keeps within the stage's room and sizes its key column to the rows it draws", async () => {
  const seeded = subscribed(
    await seededHome({ waiting: LAPTOP_WAITING, aside: LAPTOP_ASIDE, firstmate: FIRSTMATE }),
  );
  const prefs = seeded["inf:shell:preferences"] as InvokeResponse<"inf:shell:preferences">;
  const home = {
    ...seeded,
    "inf:shell:preferences": {
      ...prefs,
      appearance: { ...prefs.appearance, cardView: "list" as const },
    },
  };
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  await page.viewport(LAPTOP.width, LAPTOP.height);
  await openWindow(bridge);
  await expect
    .poll(() => list()?.querySelectorAll('[role="option"]').length)
    .toBe(LAPTOP_WAITING.length);
  await expect.poll(() => asideLine()?.textContent).toBe(`${LAPTOP_ASIDE.length + 1} put aside`);

  // Section: folded, the surface ends above the pager, though its rows scroll.
  const rows = list()?.querySelector<HTMLElement>('[role="listbox"]');
  if (!rows) throw new Error("The window drew no listbox");
  expect(rows.scrollHeight, "the list holds more rows than it shows").toBeGreaterThan(
    rows.clientHeight,
  );
  await expect.poll(overPager).toBe(0);

  // Section: the folded first mate card widens nothing: every drawn key cell
  // is as wide as the others, and the column grows only once its row draws.
  const folded = keyWidths();
  expect(new Set(folded).size, "every waiting row's key column is one width").toBe(1);

  // Section: open, the fold still ends above the pager, the first mate row's
  // key is whole, and every row, waiting or put aside, keeps one key column.
  await userEvent.click(asideLine() as HTMLButtonElement);
  await expect.poll(() => firstmateKey()?.textContent).toMatch(/ · First mate$/);
  const key = firstmateKey();
  if (!key) throw new Error("The open fold drew no first mate row");
  expect(key.scrollWidth, "the first mate row's key is drawn whole").toBeLessThanOrEqual(
    key.clientWidth,
  );
  const open = keyWidths();
  expect(new Set(open).size, "every row's key column is one width").toBe(1);
  expect(open[0], "the drawn first mate row widens the column").toBeGreaterThan(folded[0] ?? 0);
  expect(overPager()).toBe(0);

  // Section: folding it again gives the room back.
  await userEvent.click(asideLine() as HTMLButtonElement);
  await expect.poll(firstmateKey).toBeUndefined();
  expect(keyWidths()).toEqual(folded);
});
