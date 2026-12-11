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
/** A card put aside, folded at the list's foot. */
const ASIDE = {
  title: "Choose which regions the first release ships to before the store listing goes live",
  author: "crewmate",
  task: "Plan the store listing",
  decision: true,
} as const;

const rows = () => [
  ...document.querySelectorAll<HTMLElement>('[data-card-list-resting] [role="option"]'),
];

const asideRow = () => document.querySelector<HTMLElement>("[data-list-aside-row]");

/**
 * A row's parts, a waiting card's and a put-aside card's alike: its kind chip,
 * first in its second cell, and its fourth cell, which holds the card's title
 * and then its task's; `lines` counts the lines the card's title takes.
 */
function partsOf(row: HTMLElement) {
  const chip = row.children[1]?.firstElementChild;
  const cell = row.children[3];
  const title = cell && document.createTreeWalker(cell, NodeFilter.SHOW_TEXT).nextNode();
  if (!chip || !cell || !title) throw new Error("A list row drew no chip or title");
  const range = document.createRange();
  range.selectNodeContents(title);
  return {
    chip: chip.getBoundingClientRect(),
    cell,
    box: cell.getBoundingClientRect(),
    lines: range.getClientRects().length,
  };
}

const wordsOf = (card: { title: string; task?: string }) =>
  card.task ? `${card.title}  ${card.task}` : card.title;

test("at a phone's width a card list row shows its whole title, and a Mac window keeps one line", async () => {
  await page.viewport(402, 874);
  const seeded = subscribed(await seededHome({ rows: ROWS, aside: ASIDE }));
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
  document.querySelector<HTMLElement>("[data-card-list-aside] > [aria-expanded]")?.click();
  await expect.poll(asideRow).not.toBeNull();

  const drawn = [...rows(), asideRow() as HTMLElement];
  for (const [index, row] of drawn.entries()) {
    const { chip, cell, box } = partsOf(row);
    const words = wordsOf(ROWS[index] ?? ASIDE);
    expect(cell.textContent).toBe(words);
    // A one-line row at 402 px leaves the title about 50 px: one word and an ellipsis.
    expect(cell.scrollWidth, `${words} is not cut`).toBeLessThanOrEqual(cell.clientWidth);
    expect(box.width, `${words} has a readable column`).toBeGreaterThan(280);
    expect(box.top, `${words} sits under the chip's line`).toBeGreaterThanOrEqual(chip.bottom);
    expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(402);
  }
  // The long titles are wider than their column, so they wrap onto a second line rather than being cut.
  expect(partsOf(rows()[2] as HTMLElement).lines).toBeGreaterThan(1);
  expect(partsOf(asideRow() as HTMLElement).lines).toBeGreaterThan(1);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(402);

  // The same window at the smallest Mac window: each row is one 44 px line, its title beside its chip.
  await page.viewport(960, 640);
  await expect
    .poll(() => [...rows(), asideRow()].map((row) => row?.getBoundingClientRect().height))
    .toEqual([...ROWS, ASIDE].map(() => 44));
  for (const row of [...rows(), asideRow() as HTMLElement]) {
    const { chip, box } = partsOf(row);
    expect(box.left).toBeGreaterThan(chip.right);
    expect(Math.abs(box.top + box.height / 2 - (chip.top + chip.height / 2))).toBeLessThan(1);
  }

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
