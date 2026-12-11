import type { InvokeResponse } from "@shared/ipc";
import { SMALLEST_WINDOW } from "@shared/smallestWindow";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { type Rect, within } from "./layout";
import { answerStack, stageAtRest } from "./stack";
import { openWindow } from "./window";

// Source: the defect that Tab reached the card list's "N put aside" line and
// its put-aside rows with no focus ring, against docs/keyboard.md, "Seeing
// where focus is". The goal is the design system's ring on both, drawn
// inside the control's own edge, so the list's surface and the put-aside
// rows' scroller, which clip them, never cut it.
const WAITING = [
  { title: "Approve the outline for the setup guide", task: "Write the setup guide" },
  { title: "Which payment methods should the first release take?" },
  { title: "Choose the regions the store listing ships to", task: "Plan the store listing" },
];
const ASIDE = [
  { title: "Choose which regions the first release ships to", task: "Plan the store listing" },
  { title: "Review the screenshots for the store listing" },
  { title: "Approve the press kit wording" },
  { title: "Which beta testers get the first build?", task: "Run the beta" },
  { title: "Review the welcome email's subject line" },
  { title: "Choose the icon for the phone app" },
  { title: "Approve the terms of service changes", task: "Update the terms" },
  { title: "Which feedback form fields are required?" },
  { title: "Review the support page's answers" },
  { title: "Pick the docs site's landing page layout" },
];
/** A phone's browser page, as the web view's phone checks size it. */
const PHONE = { width: 402, height: 874 } as const;

const LIST = "[data-card-list-resting]";
const listbox = () => document.querySelector<HTMLElement>(`${LIST} [role="listbox"]`);
const fold = () =>
  document.querySelector<HTMLElement>(`${LIST} [data-card-list-aside] > [aria-expanded]`);
const asideRows = () => [
  ...document.querySelectorAll<HTMLElement>(`${LIST} [data-list-aside-row]`),
];
const scroller = () => document.querySelector<HTMLElement>(`${LIST} [data-card-list-aside-rows]`);

const boxOf = (element: Element): Rect => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};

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

/**
 * Tab from the waiting rows to the put-aside line, then through every
 * put-aside row to the last: each draws the inset ring, and the scroller
 * brings the focused row wholly inside its edge.
 */
async function expectRingsByTab(size: string) {
  const ring = insetRing();
  expect(ring, "the window resolves the inset ring").toContain("inset");
  listbox()?.focus();
  await userEvent.tab();
  const line = focused();
  expect(line.element, `${size}: Tab reaches the put-aside line`).toBe(fold());
  expect(line.visible, size).toBe(true);
  expect(line.ring, `${size}: the put-aside line's ring`).toBe(ring);

  const rows = asideRows();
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
    const shelf = scroller() as HTMLElement;
    expect(
      within(boxOf(row), boxOf(shelf)),
      `${size}: row ${index + 1} inside the scroller`,
    ).toEqual([]);
  }
  const shelf = scroller() as HTMLElement;
  expect(shelf.scrollTop, `${size}: the scroller scrolled to the last row`).toBeGreaterThan(0);
  shelf.scrollTop = 0;
}

test("Tab rings the card list's put-aside line and each put-aside row inside the scroller's edge", async () => {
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
  await expect
    .poll(() => document.querySelectorAll(`${LIST} [role="option"]`).length)
    .toBe(WAITING.length);
  await stageAtRest();

  // Section: Tab rings the folded put-aside line; Enter opens it, and the keyboard stays on it, ringed.
  listbox()?.focus();
  await userEvent.tab();
  expect(fold()?.getAttribute("aria-expanded")).toBe("false");
  expect(focused().element).toBe(fold());
  expect(focused().visible).toBe(true);
  expect(focused().ring, "the folded put-aside line's ring").toBe(insetRing());
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => asideRows().length).toBe(ASIDE.length);
  expect(focused().element).toBe(fold());
  expect(focused().ring).toBe(insetRing());

  // Section: the smallest window.
  await expectRingsByTab("the smallest window");

  // Section: a phone's width, where each row takes two lines or more.
  await page.viewport(PHONE.width, PHONE.height);
  await expect.poll(() => innerWidth).toBe(PHONE.width);
  await stageAtRest();
  await expectRingsByTab("a phone's width");

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
