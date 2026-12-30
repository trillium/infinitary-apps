import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { markWebViewPage } from "../../src/renderer/src/webView/webViewPage";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openWindow } from "./window";

// Source: the captain's ask that phones be fine in the web view (FORK-30, part
// fit-phone-width): below 640 px Settings shows its list, then the chosen page
// at full width with Back, in the names and order the iPhone app uses. The Mac
// window, whose smallest is 960 x 640, keeps its tabs: settings-width.test.tsx.
test("at a phone's width Settings is a list, then a page at the full width, with Back", async () => {
  await page.viewport(402, 874);
  const bridge = fakeBridge(freshHome());
  // A phone's browser through the web view, whose bridge marks the page before the window's code runs (webBridge.ts).
  markWebViewPage();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));

  const rows = [...document.querySelectorAll<HTMLElement>("[data-settings-row]")];
  expect(rows.map((row) => row.textContent)).toEqual([
    "General",
    "Appearance",
    // This page has a fine pointer, so the keys' page is offered; a device with none loses it (`sectionsOnAPhone`).
    "Keyboard",
    "Projects",
    "Intelligence",
    "Runbooks",
    "Usage",
    "Automation",
    "Integrations",
    "Devices",
    "Community",
  ]);
  expect(document.querySelector("[data-settings-tabs]")).toBeNull();
  for (const row of rows) {
    const box = row.getBoundingClientRect();
    expect(box.height, `${row.textContent} is a touch target`).toBeGreaterThanOrEqual(44);
    expect(box.right, `${row.textContent} stays in the page`).toBeLessThanOrEqual(402);
  }

  // A list is one Tab stop (docs/keyboard.md, "A new feature"): the first row until a page was opened.
  expect(rows.map((row) => row.tabIndex)).toEqual([0, ...rows.slice(1).map(() => -1)]);

  await userEvent.click(page.getByRole("button", { name: "Appearance", exact: true }));
  const section = document.querySelector<HTMLElement>('[data-settings-section="appearance"]');
  if (!section) throw new Error("The Appearance page did not open");
  expect(document.querySelector("[data-settings-row]")).toBeNull();
  // The page has the width the list's rows had, less its margins, not the 160 px beside a tab column.
  expect(section.getBoundingClientRect().width).toBeGreaterThan(340);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(402);

  // Back, as the top bar's button and as Escape, returns to the list before it leaves Settings.
  await userEvent.click(page.getByRole("button", { name: "Back" }));
  await expect.element(page.getByRole("button", { name: "Appearance", exact: true })).toBeVisible();
  // Back removed the control that held focus: it lands on the row of the page just left, now the Tab stop.
  expect(document.activeElement?.getAttribute("data-settings-row")).toBe("appearance");
  expect(
    [...document.querySelectorAll<HTMLElement>("[data-settings-row]")]
      .filter((row) => row.tabIndex === 0)
      .map((row) => row.getAttribute("data-settings-row")),
  ).toEqual(["appearance"]);
  // The arrows move within the list and the stop follows, so Shift+Tab leaves the list rather than landing in it.
  await userEvent.keyboard("{ArrowDown}");
  const moved = document.activeElement as HTMLElement | null;
  expect(moved?.getAttribute("data-settings-row")).not.toBe("appearance");
  expect(moved?.tabIndex).toBe(0);
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(document.querySelector("[data-settings-list] nav")?.contains(document.activeElement)).toBe(
    false,
  );
  await userEvent.click(page.getByRole("button", { name: "Appearance", exact: true }));
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("button", { name: "Appearance", exact: true })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Back" }));
  await expect.element(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
  expect(document.querySelector("[data-settings-row]")).toBeNull();
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
