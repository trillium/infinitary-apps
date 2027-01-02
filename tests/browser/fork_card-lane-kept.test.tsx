import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { inShown, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-916's plan, part zen-fill, and the captain's correction that a maximized live card's pager stands in its
 * own foot): only a live card keeps its pager there (fork_zenFill.css). A past card or a task record keeps the 40 px lane
 * under it that main gives it, 16 px above the window's foot, though a live card waits behind it in the stack.
 */

const TITLE = "Compare the two launch plans";

async function maximize(): Promise<void> {
  await stageAtRest();
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await stageAtRest();
}

function expectLaneKept(): void {
  const layer = inShown("[data-card-body]").closest("[data-card-layer]");
  expect(layer?.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - 16 - 40);
  const pager = document.querySelector("[data-card-pager-lane] > div")?.getBoundingClientRect();
  if (pager) expect(pager.top).toBeGreaterThanOrEqual(layer?.getBoundingClientRect().bottom ?? 0);
}

test("a maximized past card and a task record keep their lane under them with a live card behind", {
  timeout: 45000,
}, async () => {
  const home = subscribed(await seededHome({ title: TITLE }));
  const bridge = fakeBridge(home);
  bridge.answer("inf:window:control", { maximized: false });
  await page.viewport(1571, 985);
  await openWindow(bridge);
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.setState({ magazineColumns: false });

  useShellStore.getState().openPastCard("card-room-past");
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  await maximize();
  expectLaneKept();

  useShellStore.getState().openRecord("room-record");
  await expect.poll(() => inShown("[data-record-chrome]")).toBeTruthy();
  await maximize();
  expectLaneKept();
});
