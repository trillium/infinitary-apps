import type { InvokeResponse } from "@shared/ipc";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack } from "./stack";
import { openWindow } from "./window";

// Source: the captain's ask that a phone's browser be fine in the web view, and the defect a Mobile
// Safari run at 402 px found after the phone-width fit: the card list cut each title to one word.
const ROWS = [
  { title: "Which way should the page fit?", author: "crewmate", decision: true },
  { title: "Every part and where it stands", author: "crewmate" },
  {
    title: "Approve the outline for the setup guide before the first release goes out",
    author: "crewmate",
    task: "Write the setup guide",
    decision: true,
  },
  {
    title: "Which payment methods should the first release take?",
    author: "crewmate",
    task: "Plan the payments work",
    decision: true,
  },
  { title: "The docs site is updated", author: "firstmate" },
] as const;

const rows = () => [
  ...document.querySelectorAll<HTMLElement>('[data-card-list-resting] [role="option"]'),
];

/** A row's parts: its kind chip, the row's second cell, and its title in the cell that also holds its task's title. */
function partsOf(row: HTMLElement) {
  const title = row.querySelector<HTMLElement>("[data-list-row-title]");
  const chip = row.children[1]?.firstElementChild;
  const cell = title?.parentElement;
  if (!title || !chip || !cell) throw new Error("A list row drew no title or chip");
  return { title, chip: chip.getBoundingClientRect(), cell, box: cell.getBoundingClientRect() };
}

test("at a phone's width a card list row shows its whole title, and a Mac window keeps one line", async () => {
  await page.viewport(402, 874);
  const seeded = subscribed(await seededHome({ rows: ROWS }));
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
  await expect.poll(() => rows().length).toBe(ROWS.length);

  for (const [index, row] of rows().entries()) {
    const { title, chip, cell, box } = partsOf(row);
    const words = ROWS[index]?.title;
    expect(title.textContent).toBe(words);
    // A one-line row at 402 px leaves the title about 50 px: one word and an ellipsis.
    expect(cell.scrollWidth, `${words} is not cut`).toBeLessThanOrEqual(cell.clientWidth);
    expect(box.width, `${words} has a readable column`).toBeGreaterThan(280);
    expect(box.top, `${words} sits under the chip's line`).toBeGreaterThanOrEqual(chip.bottom);
    expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(402);
  }
  // The longest title is wider than its column, so it wraps onto a second line rather than being cut.
  const longest = partsOf(rows()[2] as HTMLElement).title;
  expect(longest.getClientRects().length).toBeGreaterThan(1);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(402);

  // The same window at the smallest Mac window: each row is one 44 px line, its title beside its chip.
  await page.viewport(960, 640);
  await expect
    .poll(() => rows().map((row) => row.getBoundingClientRect().height))
    .toEqual(ROWS.map(() => 44));
  for (const row of rows()) {
    const { chip, box } = partsOf(row);
    expect(box.left).toBeGreaterThan(chip.right);
    expect(Math.abs(box.top + box.height / 2 - (chip.top + chip.height / 2))).toBeLessThan(1);
  }

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
