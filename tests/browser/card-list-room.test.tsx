import type { InvokeResponse } from "@shared/ipc";
import { SMALLEST_WINDOW } from "@shared/smallestWindow";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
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

test("a long card list with its put-aside fold open stays in the card's room and scrolls", async () => {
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
  document.querySelector<HTMLElement>(`${LIST} [data-card-list-aside] > [aria-expanded]`)?.click();
  await expect.poll(asideCount).toBe(ASIDE.length);

  await expectInRoom("the smallest window");

  // The same list in a phone's browser, where each row takes two lines or more.
  await page.viewport(PHONE.width, PHONE.height);
  await expect.poll(() => innerWidth).toBe(PHONE.width);
  await expectInRoom("a phone's width");

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
