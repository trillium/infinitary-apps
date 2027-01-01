import { FACT_GAP } from "@shared/factGap";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack } from "./stack";
import { openWindow } from "./window";

// Source: the defect that in the 440 px list column beside a card, one first
// mate card naming two projects widened the key column for every row until no
// row showed its card's title. The goal is that every row there shows its
// card's title whatever the widest key is.

const PROJECTS = [
  { repoId: "repo-inf", name: "infinitary", key: "INF" },
  { repoId: "repo-web", name: "website", key: "WEB" },
  { repoId: "repo-lab", name: "quota-lab", key: "LAB" },
];

const WORK = [
  { id: "inf-1", title: "Fix the Linux window buttons", repoId: "repo-inf" },
  { id: "inf-2", title: "Add the retry probe", repoId: "repo-inf" },
  { id: "web-1", title: "Refresh the pricing page", repoId: "repo-web" },
  { id: "web-2", title: "Move the blog to the new host", repoId: "repo-web" },
  { id: "lab-1", title: "Read the quota ledger again", repoId: "repo-lab" },
];

const ROWS = [
  { id: "card-web-1", taskId: "web-1", title: "Merge the new pricing page?" },
  { id: "card-inf-1", taskId: "inf-1", title: "Which window buttons should Linux draw?" },
  { id: "card-mate", title: "Read the release notes before the alpha?" },
  { id: "card-lab-1", taskId: "lab-1", title: "Which ledger row is right?" },
  { id: "card-inf-2", taskId: "inf-2", title: "Which test owns the flaky retry?" },
  { id: "card-web-2", taskId: "web-2", title: "Keep the old blog addresses?" },
  {
    id: "card-mate-web",
    related: ["web-2", "inf-2"],
    title: "Move the blog before the launch?",
  },
];

const ASIDE = {
  id: "card-web-aside",
  taskId: "web-2",
  title: "Choose which regions the first release ships to",
  aside: true,
};

const column = () => document.querySelector<HTMLElement>('[data-view-column="list"]');
const waiting = () => [...(column()?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
const asideRow = () => column()?.querySelector<HTMLElement>("[data-list-aside-row]") ?? null;

/** A row's key and the cell its card's title leads, with whether each is cut short of its words. */
function partsOf(row: HTMLElement) {
  const key = row.querySelector<HTMLElement>("[data-list-row-key]");
  const title = key?.nextElementSibling;
  if (!key || !title) throw new Error("A list row drew no key or no title");
  const cut = (cell: Element) => cell.scrollWidth > cell.clientWidth;
  return {
    key: key.textContent,
    keyCut: cut(key),
    title: title.textContent ?? "",
    titleCut: cut(title),
  };
}

test("every row of the list column beside a card shows its card's title beside the widest key", async () => {
  // Wide enough for the list to stand in its own column beside the card.
  await page.viewport(1920, 1040);
  const home = subscribed(
    await seededHome({ projects: PROJECTS, work: WORK, rows: [...ROWS, ASIDE] }),
  );
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  await openWindow(bridge);
  await expect.poll(() => waiting().length).toBe(ROWS.length);
  column()?.querySelector<HTMLElement>("[data-card-list-aside] > [aria-expanded]")?.click();
  await expect.poll(asideRow).not.toBeNull();

  // The row that names two projects draws its whole key, the widest here.
  const widest = waiting().find((row) => row.dataset.listRowId === "card-mate-web");
  expect(partsOf(widest as HTMLElement)).toMatchObject({
    key: ["WEB", "INF", "First mate"].join(FACT_GAP),
    keyCut: false,
  });
  for (const row of [...waiting(), asideRow() as HTMLElement]) {
    const id = row.dataset.listRowId ?? row.dataset.listAsideRow;
    const parts = partsOf(row);
    const card = [...ROWS, ASIDE].find((each) => each.id === id);
    expect(
      parts.title.startsWith(card?.title ?? "no such card"),
      `${id} leads with its title`,
    ).toBe(true);
    expect(parts.titleCut, `${id} shows its title whole`).toBe(false);
  }

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
