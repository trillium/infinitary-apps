import type { InvokeResponse } from "@shared/ipc";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack } from "./stack";
import { openSize, openWindow } from "./window";

// FORK-494, the captain's ask for "filtered or per-project card lists in the
// web view": the card list draws a heading per project over its rows while
// they are about two projects or more, lined up with the rows, and its keys
// step through the rows in the order they are drawn.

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

/** The stack's order, the most urgent first; the first mate's own card is about no task. */
const ROWS = [
  { id: "card-web-1", taskId: "web-1", title: "Merge the new pricing page?" },
  { id: "card-inf-1", taskId: "inf-1", title: "Which window buttons should Linux draw?" },
  { id: "card-mate", title: "Read the release notes before the alpha?" },
  { id: "card-lab-1", taskId: "lab-1", title: "Which ledger row is right?" },
  { id: "card-inf-2", taskId: "inf-2", title: "Which test owns the flaky retry?" },
  { id: "card-web-2", taskId: "web-2", title: "Keep the old blog addresses?" },
];

const listbox = () =>
  document.querySelector<HTMLElement>('[data-card-list-resting] [role="listbox"]');

/** Each heading's words and the rows under it, top to bottom. */
const groups = () =>
  [...(listbox()?.querySelectorAll<HTMLElement>("[data-card-list-group]") ?? [])].map((group) => ({
    name: group.getAttribute("aria-label"),
    head: group.querySelector<HTMLElement>("[data-card-list-group-head]")?.innerText,
    rows: [...group.querySelectorAll('[role="option"]')].map((row) =>
      row.getAttribute("data-list-row-id"),
    ),
  }));

const litRow = () =>
  listbox()
    ?.querySelector('[role="option"][aria-selected="true"]')
    ?.getAttribute("data-list-row-id");

test("the card list groups its rows by project, and its keys step through them as drawn", async () => {
  const seeded = subscribed(await seededHome({ projects: PROJECTS, work: WORK, rows: ROWS }));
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
  await openSize();
  await openWindow(bridge);

  // Section: the website's rows, then infinitary's, the first mate's and quota-lab's.
  await expect.poll(() => groups().map((group) => group.name)).toEqual([
    "website",
    "infinitary",
    "No project",
    "quota-lab",
  ]);
  expect(groups()).toEqual([
    { name: "website", head: "WEBSITE\n2", rows: ["card-web-1", "card-web-2"] },
    { name: "infinitary", head: "INFINITARY\n2", rows: ["card-inf-1", "card-inf-2"] },
    { name: "No project", head: "NO PROJECT\n1", rows: ["card-mate"] },
    { name: "quota-lab", head: "QUOTA-LAB\n1", rows: ["card-lab-1"] },
  ]);
  // The headings are drawn for the eye: the rows stay the listbox's only options.
  expect(listbox()?.querySelectorAll('[role="option"]')).toHaveLength(ROWS.length);

  // Section: each heading starts where its rows' kind chips do.
  for (const group of listbox()?.querySelectorAll<HTMLElement>("[data-card-list-group]") ?? []) {
    const head = group.querySelector<HTMLElement>("[data-card-list-group-head] > span");
    const chip = group.querySelector<HTMLElement>('[role="option"] > :nth-child(2) > *');
    if (!head || !chip) throw new Error("A group drew no heading or no chip");
    expect(
      Math.abs(head.getBoundingClientRect().left - chip.getBoundingClientRect().left),
    ).toBeLessThan(1);
  }

  // Section: ↓, ↑, End and Home light the rows in the drawn order, going round.
  listbox()?.focus();
  await expect.poll(litRow).toBe("card-web-1");
  const steps: [string, string][] = [
    ["{ArrowDown}", "card-web-2"],
    ["{ArrowDown}", "card-inf-1"],
    ["{ArrowUp}", "card-web-2"],
    ["{End}", "card-lab-1"],
    ["{ArrowDown}", "card-web-1"],
    ["{ArrowUp}", "card-lab-1"],
    ["{Home}", "card-web-1"],
  ];
  for (const [key, lit] of steps) {
    await userEvent.keyboard(key);
    await expect.poll(litRow, { message: `${key} lights ${lit}` }).toBe(lit);
  }

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
