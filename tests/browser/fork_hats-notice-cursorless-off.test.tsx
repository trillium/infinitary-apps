import { DEFAULT_HATS } from "@shared/hats";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { showHatNotice } from "../../src/renderer/src/hats/hatsState";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Intent: a refused command's words are drawn while Cursorless is off, so
 * Open Cursorless cheatsheet says why the browser did not open the page
 * (docs/hats.md, "The status line"; found on FORK-2387).
 * Failure: no status line appears for the notice while Cursorless is off.
 */

const TITLE = "Rename the file";

test("a command's refusal shows in the status line while Cursorless is off", async () => {
  const home = subscribed(await seededHome({ title: TITLE }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  await openSize();
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  bridge.push("inf:settings:hats", { ...DEFAULT_HATS, enabled: false });
  await expect.poll(() => document.querySelector("[data-hats-overlay]")).toBeNull();
  showHatNotice("The browser could not open the page");
  await expect
    .poll(() => document.querySelector("[data-hats-status]")?.textContent)
    .toBe("The browser could not open the page");
  expect(document.querySelector("[data-hat]")).toBeNull();
});
