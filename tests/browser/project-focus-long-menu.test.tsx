import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { windowBox, within } from "./layout";
import { atRest, menuItems, nameOf, one, openMore, phase, press, taken } from "./projectRow";
import { messageBox } from "./prompt";
import { openWindow } from "./window";

// A phone's page puts nearly every project behind the top bar's +N pill, and
// its menu had no end: past about 29 projects the rest were off the page, and
// focus on one far down scrolled the top bar away. The menu ends inside the
// page and scrolls, so each project can be read and tapped.

const PHONE = { width: 402, height: 874 };

/** More projects than the page's height holds, in the order the row draws them. */
const PROJECTS = [
  ...["website", "recipes", "garden-journal", "customer-portal", "field-notes", "invoice-maker"],
  ...["photo-archive", "trail-maps", "reading-list", "home-sensors", "choir-schedule", "seed-swap"],
  ...["bike-repairs", "tide-tables", "language-cards", "bakery-orders", "star-charts", "podcast"],
  ...["wedding-site", "chess-club", "weather-station", "budget-sheet", "dog-walks", "print-shop"],
  ...["museum-guide", "allotment", "running-log", "film-diary", "tool-library", "bird-counts"],
  ...["letter-press", "river-levels", "quilt-patterns", "ferry-times"],
].map((name, index) => ({
  repoId: `repo-${name}`,
  name,
  key: `P${String(index + 1).padStart(2, "0")}`,
}));

const LAST = PROJECTS[PROJECTS.length - 1] as (typeof PROJECTS)[number];

const WORK = [
  { id: "web-1", title: "Refresh the pricing page", repoId: "repo-website" },
  { id: "fer-1", title: "Read the winter timetable", repoId: LAST.repoId },
];

/** The menu ends inside the page with more than it shows at once, and the page under it has not moved. */
function heldInPage(menu: HTMLElement, when: string): void {
  expect(within(menu.getBoundingClientRect(), windowBox()), `the menu, ${when}`).toEqual([]);
  expect(menu.scrollHeight, `the menu scrolls, ${when}`).toBeGreaterThan(menu.clientHeight);
  expect(menu.scrollWidth, `only up and down, ${when}`).toBe(menu.clientWidth);
  expect(one("[data-topbar]").getBoundingClientRect().top, `the top bar, ${when}`).toBe(0);
}

/**
 * The project's row in the menu lies whole inside it and takes a tap, short
 * of its end, where a scrollbar the system draws over the menu may still show.
 */
function readsWhole(item: HTMLElement | undefined, menu: HTMLElement, when: string): void {
  if (!item) throw new Error(`The menu lists no such project, ${when}`);
  const name = `${nameOf(item)}, ${when}`;
  expect(within(item.getBoundingClientRect(), menu.getBoundingClientRect()), name).toEqual([]);
  expect(taken(item, ["middle", "start", "top"]), name).toEqual([]);
}

test("a +N menu longer than a phone's page scrolls inside it, from its first project to its last", async () => {
  const seeded = subscribed(
    await seededHome({ projects: PROJECTS, work: WORK, waitsOn: WORK.map((task) => task.id) }),
  );
  const bridge = fakeBridge({
    ...seeded,
    // The window saves the project it is focused on.
    "inf:settings:layout:set": (layout) => layout,
  });
  const board = seeded["inf:tasks:board"];
  if (!board || typeof board === "function") throw new Error("The seeded home read no board");
  await page.viewport(PHONE.width, PHONE.height);
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);
  bridge.push("inf:tasks", board);
  await expect.poll(() => document.querySelector("[data-project-focus-pill]")).not.toBeNull();

  // Section: from All projects the menu starts at its first project, and
  // scrolled to its end, as a finger does, its last one takes a tap.
  await press("[data-project-focus-pill]");
  await expect.poll(phase).toBe("open");
  await atRest();
  let menu = await openMore();
  heldInPage(menu, "from All projects");
  expect(menuItems(menu).at(-1)?.dataset.projectFocusOption).toBe(LAST.key);
  readsWhole(menuItems(menu)[0], menu, "from All projects");
  menu.scrollTop = menu.scrollHeight;
  readsWhole(menuItems(menu).at(-1), menu, "scrolled to the end");
  await press(`[data-project-focus-menu] [data-project-focus-option="${LAST.key}"]`);
  await expect.poll(phase).toBe("closed");
  expect(one("[data-project-focus-pill]").textContent).toContain(LAST.name);

  // Section: focused on that project, the menu opens at it, and the page stays put.
  one("[data-project-focus-pill]").focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(phase).toBe("open");
  await atRest();
  menu = await openMore();
  heldInPage(menu, "focused far down the list");
  const focused = document.activeElement as HTMLElement;
  expect(focused.dataset.projectFocusOption).toBe(LAST.key);
  expect(focused.getAttribute("aria-checked")).toBe("true");
  readsWhole(focused, menu, "focused far down the list");

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
