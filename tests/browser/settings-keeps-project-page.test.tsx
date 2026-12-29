import type { RepoView } from "@shared/repos";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { afterNextFrame, shown } from "./devicesTab";
import { seededHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * FORK-1677: tests/e2e/workspace-inference.spec.ts's project-policy journey
 * lost its open project page in Settings -> Projects to the Projects list.
 * Its screenshot of the page, taller than the window, captured past the
 * window's edge, and while Chromium does that it reads every max-width query
 * as matching for a moment, so Settings drew the phone's list of sections in
 * place of the shown section and drew the section again on its first view.
 * The Mac window is never narrower than 960 px, so it keeps its tabs through
 * such a reading; a width below 640 px held for two frames stands for it here.
 */

const PROJECT = { name: "garden", key: "GAR" } as const;

test("the Mac window keeps an open project's page through a moment it reads a phone's width", async () => {
  const home = await seededHome(PROJECT);
  const repo = (home["inf:repos:list"] as RepoView[]).find((one) => one.name === PROJECT.name);
  if (!repo) throw new Error(`The seeded home lists no ${PROJECT.name}`);
  const bridge = fakeBridge(home);
  // The page's Runs in asks how this home's container apps are; a home that cannot say answers null.
  bridge.answer("inf:computers:container-apps", null);
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Projects", exact: true }));
  (await shown(`[data-project-line="${repo.id}"]`)).click();
  await shown(`[data-project="${repo.id}"]`);

  await page.viewport(402, 874);
  await afterNextFrame();
  expect(document.querySelector("[data-settings-row]")).toBeNull();
  await openSize();
  await afterNextFrame();
  expect(document.querySelector(`[data-project="${repo.id}"]`)).not.toBeNull();
  expect(document.querySelector(`[data-project-line="${repo.id}"]`)).toBeNull();
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
