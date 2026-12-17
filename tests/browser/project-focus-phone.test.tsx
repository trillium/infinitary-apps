import type { ThisMac } from "@shared/devices";
import type { InvokeResponse } from "@shared/ipc";
import type { UpdateStatus } from "@shared/update";
import { DEFAULT_USAGE_QUERY } from "@shared/usage";
import { afterEach, expect, test, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { refreshUpdateStatus } from "../../src/renderer/src/app/updateState";
import { type Answers, fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { windowBox, within } from "./layout";
import { all, atRest, menuItems, nameOf, one, openMore, phase, press, taken } from "./projectRow";
import { messageBox } from "./prompt";
import { APP_WINDOW, openWindow } from "./window";

// A web view page on a phone, 402 px wide: the open project row ran under the
// top bar's buttons, so a tap on its +N pill opened the update notice and its
// closing arrow could not be pressed. Every pill of the row, its +N pill and
// its closing arrow can be read and tapped whole, with the buttons the bar
// holds in December, on a page whose computer controls another one's first
// mate and in a right-to-left language too.

const PHONE = { width: 402, height: 874 };

const PROJECTS = [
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
const CONTROLS: ThisMac = {
  role: "view",
  name: "Mac mini",
  address: "192.168.1.20",
  joinedAt: Date.now() - 3_600_000,
  contact: "in-reach",
  readOnly: null,
  heardAt: Date.now(),
  caughtUp: 0,
};

afterEach(() => {
  vi.useRealTimers();
});

/** The bar's own buttons, one per item: a closed panel keeps its buttons in the page beside its own. */
const buttons = () =>
  all("[data-topbar-actions] > *").map((item) =>
    item.matches("button") ? item : (item.querySelector<HTMLElement>("button") ?? item),
  );

const shown = (element: HTMLElement) => getComputedStyle(element).visibility === "visible";

/** Every control drawn in the row and the bar lies in the page and takes a tap anywhere on it. */
function readsWhole(when: string): void {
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
const inRow = () =>
  all('[data-project-focus-row] [role="radio"]')
    .map((pill) => pill.dataset.projectFocusOption)
    .slice(1);

/**
 * Resolves as the row opens, before the page draws a frame. Reduced motion
 * makes opening a cut (the design skill's ProjectFocus page), so every pill is
 * in its place by then: a pill still waiting for its glide lies unseen over
 * All projects and takes its taps.
 */
function opensRow(): Promise<void> {
  return new Promise((resolve) => {
    new MutationObserver((_, watch) => {
      if (phase() !== "open") return;
      watch.disconnect();
      resolve();
    }).observe(one("[data-project-focus]"), { attributeFilter: ["data-project-focus"] });
  });
}

async function openRow() {
  await press("[data-project-focus-pill]");
  await expect.poll(phase).toBe("open");
  await atRest();
}

async function foldRow() {
  await press("[data-project-focus-fold]");
  await expect.poll(phase).toBe("closed");
  await atRest();
}

/** Opens the +N pill's menu, whole in the page, with each project the row leaves out. */
async function openMenu(when: string) {
  const left = PROJECTS.map((project) => project.key).filter((key) => !inRow().includes(key));
  const menu = await openMore();
  expect(menuItems(menu).map((item) => item.dataset.projectFocusOption)).toEqual(left);
  expect(within(menu.getBoundingClientRect(), windowBox()), `the menu, ${when}`).toEqual([]);
}

test("on a phone's page every control of the open project row can be tapped beside the bar's buttons", async () => {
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

  // December, when the bar may hold Wrapped's button; none until a task finished.
  const december = `${new Date().getFullYear()}-12`;
  vi.setSystemTime(new Date(`${december}-20T12:00:00`));
  await page.viewport(PHONE.width, PHONE.height);
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);
  bridge.push("inf:tasks", board);
  await expect.poll(() => all("[data-project-focus-pill]")).toHaveLength(1);

  // Section: with no update waiting, the focused project keeps its pill
  // without its counts, and the rest go behind the +N pill.
  await openRow();
  await openMenu("with no update waiting");
  await press('[data-project-focus-menu] [data-project-focus-option="WEB"]');
  await expect.poll(phase).toBe("closed");
  await openRow();
  readsWhole("focused on a short name");
  expect(inRow()).toEqual(["WEB"]);
  expect(one('[data-project-focus-option="WEB"]').getAttribute("aria-checked")).toBe("true");
  expect(buttons().filter(shown)).toHaveLength(buttons().length);
  await press('[data-project-focus-option="all"]');
  await expect.poll(phase).toBe("closed");

  update = UPDATE;
  await refreshUpdateStatus();
  await expect.poll(() => buttons().map(nameOf)).toContain("Update available: 0.1.31");
  const held = buttons().length;

  // Section: beside the update, music and Settings buttons, and the +N pill opens its menu.
  await openRow();
  readsWhole("with an update waiting");
  expect(buttons().filter(shown)).toHaveLength(held);
  await openMenu("with an update waiting");

  // Section: focused on a project the row has no room for, the +N pill wears
  // the focus, and a key that opens the row lands on it.
  await press('[data-project-focus-menu] [data-project-focus-option="POR"]');
  await expect.poll(phase).toBe("closed");
  one("[data-project-focus-pill]").focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(phase).toBe("open");
  await atRest();
  readsWhole("focused on the longest name");
  expect(buttons().filter(shown)).toHaveLength(held);
  expect(inRow()).not.toContain("POR");
  expect(all("[data-project-focus-more][data-pf-focused]")).toHaveLength(1);
  expect(document.activeElement).toBe(one("[data-project-focus-more]"));
  await openMenu("focused on the longest name");
  expect((document.activeElement as HTMLElement).dataset.projectFocusOption).toBe("POR");
  await userEvent.keyboard("{Escape}");
  await press('[data-project-focus-option="all"]');
  await expect.poll(phase).toBe("closed");

  // Section: on a page whose computer controls another, the line that says so
  // takes the bar's start, and steps aside with the buttons.
  bridge.push("inf:devices:this-mac", CONTROLS);
  await expect.poll(() => all("[data-remote-control]")).toHaveLength(1);
  await press("[data-project-focus-pill] .fm-pf-arrow");
  await expect.poll(phase).toBe("open");
  await atRest();
  readsWhole("while its computer controls another");
  expect([one("[data-remote-control]"), ...buttons()].filter(shown)).toEqual([]);
  await foldRow();
  expect([one("[data-remote-control]"), ...buttons()].filter(shown)).toHaveLength(held + 1);
  bridge.push("inf:devices:this-mac", { role: "home", left: null });
  await expect.poll(() => all("[data-remote-control]")).toHaveLength(0);

  // Section: Wrapped's labelled button leaves no room for the row beside it,
  // so the bar's buttons step aside while the row is open and come back.
  finishedEver = 3;
  bridge.push("inf:tasks", board);
  await expect.poll(() => all('[data-wrapped-door="label"]')).toHaveLength(1);
  await press("[data-project-focus-pill] .fm-pf-arrow");
  await expect.poll(phase).toBe("open");
  await atRest();
  readsWhole("beside Wrapped's label");
  expect(buttons().filter(shown)).toEqual([]);
  await foldRow();
  expect(buttons().filter(shown)).toHaveLength(held + 1);

  // Section: once Wrapped was opened its button is an icon, and all of them stay.
  const opened = { ...prefs.appearance, usageWrappedOpened: `${december}-02` };
  bridge.push("inf:shell:preferences", { ...prefs, appearance: opened });
  await expect.poll(() => all('[data-wrapped-door="icon"]')).toHaveLength(1);
  await openRow();
  readsWhole("beside Wrapped's icon");
  expect(buttons().filter(shown)).toHaveLength(held + 1);
  await foldRow();

  // Section: right to left, the buttons are at the left and the row keeps clear of them there.
  bridge.push("inf:shell:preferences", { ...prefs, appearance: { ...opened, language: "ar" } });
  await expect.poll(() => getComputedStyle(one("[data-topbar]")).direction).toBe("rtl");
  await openRow();
  readsWhole("in Arabic");
  expect(buttons().filter(shown)).toHaveLength(held + 1);
  await openMenu("in Arabic");
  await userEvent.keyboard("{Escape}");
  await foldRow();

  // Section: the app's own window has room for every project and every count, in either direction.
  await page.viewport(APP_WINDOW.width, APP_WINDOW.height);
  for (const language of ["ar", "en"] as const) {
    const way = language === "ar" ? "rtl" : "ltr";
    bridge.push("inf:shell:preferences", { ...prefs, appearance: { ...opened, language } });
    await expect.poll(() => getComputedStyle(one("[data-topbar]")).direction).toBe(way);
    await openRow();
    readsWhole(`in a window, ${way}`);
    expect(inRow()).toEqual(PROJECTS.map((project) => project.key));
    expect(all("[data-project-focus-more]")).toHaveLength(0);
    for (const pill of all('[data-project-focus-row] [role="radio"]')) {
      const counts = [...pill.querySelectorAll<HTMLElement>("[data-pf-count]")];
      expect(
        counts.map((count) => count.offsetWidth > 0),
        `${nameOf(pill)} shows its counts`,
      ).toEqual([true, true]);
    }
    await foldRow();
  }

  // Section: Reduce motion's badge takes the rest of a phone's bar, so the buttons step aside.
  await page.viewport(PHONE.width, PHONE.height);
  await commands.emulateReducedMotion("reduce");
  await expect.poll(() => buttons().length).toBe(held + 2);
  const open = opensRow();
  one("[data-project-focus-pill]").click();
  await open;
  readsWhole("beside the reduced motion badge, the moment it opens");
  expect(buttons().filter(shown)).toEqual([]);

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
