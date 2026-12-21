import { WEB_VIEW_PAGE_ATTRIBUTE } from "../../src/renderer/src/webView/webViewPage";
import type { Appearance } from "@shared/preferences";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Zen mode in a browser's page (docs/renderer.md, "Zen mode"), FORK-905's approved plan: words
 * alone apply the layout without full screen, and only the Zen switch leaves, so a refused
 * full-screen request or the browser ending its full screen leaves the page in Zen.
 */

const root = document.documentElement;

test("a browser's page keeps Zen through a refused full-screen request and the browser's own exit", async () => {
  root.setAttribute(WEB_VIEW_PAGE_ATTRIBUTE, "");
  const request = vi.fn(() => Promise.reject(new Error("a request without a press")));
  root.requestFullscreen = request;
  const home = freshHome();
  const read = home["inf:settings:appearance:get"];
  if (!read || typeof read === "function") throw new Error("The home reads no appearance");
  const saved: Appearance = read;
  const bridge = fakeBridge(home);
  bridge.answer("inf:settings:appearance:get", () => saved);
  bridge.answer("inf:settings:appearance:set", (appearance) => appearance);
  await openSize();
  await openWindow(bridge);

  await userEvent.click(page.getByRole("button", { name: "Zen mode", exact: true }));
  await expect.poll(() => request.mock.calls.length).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(root.hasAttribute("data-zen")).toBe(true);

  document.dispatchEvent(new Event("fullscreenchange"));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(root.hasAttribute("data-zen")).toBe(true);
  root.removeAttribute(WEB_VIEW_PAGE_ATTRIBUTE);
});
