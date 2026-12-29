import type { ThisMac } from "@shared/devices";
import type { InvokeResponse } from "@shared/ipc";
import type { UpdateStatus } from "@shared/update";
import { DEFAULT_USAGE_QUERY } from "@shared/usage";
import { expect, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { refreshUpdateStatus } from "../../src/renderer/src/app/updateState";
import { type Answers, fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { windowBox, within } from "./layout";
import { all, atRest, menuItems, nameOf, one, openMore, phase, press, taken } from "./projectRow";
import { messageBox } from "./prompt";
import { openWindow } from "./window";

/**
 * A web view page on a phone, 402 px wide, as the open project row's tests
 * draw it (docs/project-focus.md): the window with four projects, what the
 * top bar may hold beside the row, and whether each control can be read and
 * tapped whole. A file opens one window and each test has one time limit, so
 * the row's states are split over three files: beside the bar's buttons
 * (project-focus-phone), where the buttons step aside
 * (project-focus-phone-aside), and in either direction
 * (project-focus-phone-direction).
 */

const PHONE = { width: 402, height: 874 };

export const PROJECTS = [
  { repoId: "repo-web", name: "website", key: "WEB" },
  { repoId: "repo-rec", name: "recipes", key: "REC" },
  { repoId: "repo-gar", name: "garden-journal", key: "GAR" },
  { repoId: "repo-por", name: "customer-portal-redesign", key: "POR" },
];

const WORK = [
  { id: "web-1", title: "Refresh the pricing page", repoId: "repo-web" },
  { id: "rec-1", title: "Import the old recipes", repoId: "repo-rec" },
  { id: "gar-1", title: "Plan the spring beds", repoId: "repo-gar" },
  { id: "por-1", title: "Draw the new sign-in page", repoId: "repo-por" },
];

const UPDATE: UpdateStatus = {
  currentVersion: "0.1.30",
  channel: "stable",
  latestVersion: "0.1.31",
  updateAvailable: true,
  releaseUrl: null,
  upgradeCommand: "brew upgrade",
};

/** A computer that controls the first mate on another, whose name the bar's start then says. */
export const CONTROLS: ThisMac = {
  role: "view",
  name: "Mac mini",
  address: "192.168.1.20",
  joinedAt: Date.now() - 3_600_000,
  contact: "in-reach",
  readOnly: null,
  heardAt: Date.now(),
  caughtUp: 0,
};

type Appearance = InvokeResponse<"inf:shell:preferences">["appearance"];

/**
 * Opens the window on a phone's page in December, when the bar may hold
 * Wrapped's button; it holds none until a task finished, and no update waits.
 */
export async function openPhone() {
  const seeded = subscribed(
    await seededHome({ projects: PROJECTS, work: WORK, waitsOn: WORK.map((task) => task.id) }),
  );
  const prefs = seeded["inf:shell:preferences"] as InvokeResponse<"inf:shell:preferences">;
  const usageOf = seeded["inf:usage:summary"] as Extract<
    Answers["inf:usage:summary"],
    (...args: never[]) => unknown
  >;
  const usage = await usageOf(DEFAULT_USAGE_QUERY);
  let finishedEver = 0;
  let update: UpdateStatus = { ...UPDATE, latestVersion: null, updateAvailable: false };
  const bridge = fakeBridge({
    ...seeded,
    "inf:update:status": () => update,
    "inf:usage:summary": () => ({ ...usage, finishedEver }),
    // The window saves the project it is focused on.
    "inf:settings:layout:set": (layout) => layout,
  });
  const board = seeded["inf:tasks:board"];
  if (!board || typeof board === "function") throw new Error("The seeded home read no board");

  const december = `${new Date().getFullYear()}-12`;
  onTestFinished(() => {
    vi.useRealTimers();
  });
  vi.setSystemTime(new Date(`${december}-20T12:00:00`));
  await page.viewport(PHONE.width, PHONE.height);
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);
  bridge.push("inf:tasks", board);
  await expect.poll(() => all("[data-project-focus-pill]")).toHaveLength(1);

  const setAppearance = (change: Partial<Appearance>) =>
    bridge.push("inf:shell:preferences", {
      ...prefs,
      appearance: { ...prefs.appearance, ...change },
    });

  return {
    bridge,
    /** An update waits: the bar's button for it is drawn. Answers how many buttons the bar holds then. */
    async offerUpdate(): Promise<number> {
      update = UPDATE;
      await refreshUpdateStatus();
      await expect.poll(() => buttons().map(nameOf)).toContain("Update available: 0.1.31");
      return buttons().length;
    },
    /** Tasks finished this year: the bar holds Wrapped's button, with its label until it is opened. */
    async offerWrapped(): Promise<void> {
      finishedEver = 3;
      bridge.push("inf:tasks", board);
      await expect.poll(() => all('[data-wrapped-door="label"]')).toHaveLength(1);
    },
    /** Wrapped was opened this December: its button is an icon. */
    async openedWrapped(): Promise<void> {
      setAppearance({ usageWrappedOpened: `${december}-02` });
      await expect.poll(() => all('[data-wrapped-door="icon"]')).toHaveLength(1);
    },
    /** The window reads in `language`, Wrapped's button still an icon, and lays its bar out that way. */
    async readIn(language: "ar" | "en"): Promise<"rtl" | "ltr"> {
      const way = language === "ar" ? "rtl" : "ltr";
      setAppearance({ usageWrappedOpened: `${december}-02`, language });
      await expect.poll(() => getComputedStyle(one("[data-topbar]")).direction).toBe(way);
      return way;
    },
  };
}

/** The bar's own buttons, one per item: a closed panel keeps its buttons in the page beside its own. */
export const buttons = () =>
  all("[data-topbar-actions] > *").map((item) =>
    item.matches("button") ? item : (item.querySelector<HTMLElement>("button") ?? item),
  );

export const shown = (element: HTMLElement) => getComputedStyle(element).visibility === "visible";

/** Every control drawn in the row and the bar lies in the page and takes a tap anywhere on it. */
export function readsWhole(when: string): void {
  const drawn = [...all("[data-project-focus] button"), ...buttons()].filter(shown);
  for (const control of drawn) {
    const name = `${nameOf(control)}, ${when}`;
    expect(within(control.getBoundingClientRect(), windowBox()), `${name}: past the page`).toEqual(
      [],
    );
    expect(taken(control), `${name}: taken`).toEqual([]);
  }
  expect(document.documentElement.scrollWidth, `the page is no wider, ${when}`).toBe(innerWidth);
}

/** The keys of the projects the row draws, after All projects. */
export const inRow = () =>
  all('[data-project-focus-row] [role="radio"]')
    .map((pill) => pill.dataset.projectFocusOption)
    .slice(1);

export async function openRow() {
  await press("[data-project-focus-pill]");
  await expect.poll(phase).toBe("open");
  await atRest();
}

/** Opens the row by the pill's arrow, as `openRow` does by its middle. */
export async function openRowByArrow() {
  await press("[data-project-focus-pill] .fm-pf-arrow");
  await expect.poll(phase).toBe("open");
  await atRest();
}

export async function foldRow() {
  await press("[data-project-focus-fold]");
  await expect.poll(phase).toBe("closed");
  await atRest();
}

/** Opens the +N pill's menu, whole in the page, with each project the row leaves out. */
export async function openMenu(when: string) {
  const left = PROJECTS.map((project) => project.key).filter((key) => !inRow().includes(key));
  const menu = await openMore();
  expect(menuItems(menu).map((item) => item.dataset.projectFocusOption)).toEqual(left);
  expect(within(menu.getBoundingClientRect(), windowBox()), `the menu, ${when}`).toEqual([]);
}
