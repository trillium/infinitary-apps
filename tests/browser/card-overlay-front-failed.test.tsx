import { CARD_OVERLAY_ATTRIBUTE } from "@shared/cardOverlay";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openWindow } from "./window";

/**
 * The captain: "know which card is at the forefront of the web of the desktop application"
 * (docs/devices.md, "What is in front of the captain"). A warm panel whose first reads failed
 * is hidden when it says so, and says nothing of what it shows.
 */
test("a panel whose first reads fail reports nothing", async () => {
  const bridge = fakeBridge(freshHome());
  bridge.answer("inf:overlay:start", async () => {
    throw new Error("The first reads failed.");
  });
  bridge.answer("inf:overlay:ready", { ok: true });
  bridge.answer("inf:overlay:pointer", { ok: true });
  bridge.answer("inf:overlay:wide", { ok: true });
  bridge.answer("inf:overlay:hide", { ok: true });
  document.documentElement.setAttribute(CARD_OVERLAY_ATTRIBUTE, "");
  await page.viewport(592, 945);
  await openWindow(bridge);
  await expect.poll(() => bridge.requests("inf:overlay:ready").length).toBeGreaterThan(0);
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(bridge.requests("inf:view:front")).toEqual([]);
});
