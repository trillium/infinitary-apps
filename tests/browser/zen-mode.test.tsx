import type { Appearance } from "@shared/preferences";
import { expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Zen mode (docs/renderer.md, "Zen mode"), FORK-905's approved plan: the captain asked for a mode
 * that takes the whole screen and cuts wasted space. In the window it hides the top bar and folds
 * the side panels, the top bar returns once the pointer has rested on the top edge for 300 ms,
 * the top bar's Zen button and Settings' switch both reach it, and the switch's off removes the
 * button and leaves Zen.
 */

const root = document.documentElement;
const bar = () => document.querySelector<HTMLElement>("[data-topbar]");
const zenButton = () => document.querySelector<HTMLElement>("[data-zen-button]");
const shown = () =>
  bar() ? getComputedStyle(bar() as HTMLElement).visibility === "visible" : false;
const pointerAt = (y: number) =>
  cdp().send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 400, y });

test("the button enters Zen, the top bar returns after a 300 ms rest on the top edge, and the switch's off leaves", async () => {
  const home = freshHome();
  const read = home["inf:settings:appearance:get"];
  if (!read || typeof read === "function") throw new Error("The home reads no appearance");
  let saved: Appearance = read;
  const bridge = fakeBridge(home);
  bridge.answer("inf:settings:appearance:get", () => saved);
  bridge.answer("inf:settings:appearance:set", (appearance) => {
    saved = appearance;
    return saved;
  });
  await openSize();
  await openWindow(bridge);

  // Section: the usual window has the button before Settings and no Zen mark.
  await expect.poll(() => zenButton()?.getAttribute("aria-pressed")).toBe("false");
  const actions = [...(bar()?.querySelector("[data-topbar-actions]")?.children ?? [])];
  const labels = actions.map((each) => each.getAttribute("aria-label"));
  expect(labels.indexOf("Zen mode")).toBe(labels.indexOf("Settings") - 1);
  expect(root.hasAttribute("data-zen")).toBe(false);
  expect(shown()).toBe(true);

  // Section: a press saves this window's Zen, hides the top bar and folds the side panels.
  await userEvent.click(page.getByRole("button", { name: "Zen mode" }));
  await expect.poll(() => saved.zen).toBe(true);
  await expect.poll(() => root.hasAttribute("data-zen")).toBe(true);
  expect(root.hasAttribute("data-rails-folded")).toBe(true);
  await expect.poll(shown).toBe(false);

  // Section: a pointer passing the top edge in well under 300 ms brings nothing back.
  await pointerAt(1);
  await new Promise((resolve) => setTimeout(resolve, 100));
  await pointerAt(300);
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(root.hasAttribute("data-zen-bar")).toBe(false);
  expect(shown()).toBe(false);

  // Section: the bar is still away 299 ms into a rest and back at 300 ms. Timers are faked for this
  // rest alone, so a busy runner cannot move the 300 ms against the read.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const move = (clientY: number) =>
      document.dispatchEvent(new PointerEvent("pointermove", { clientY, pointerType: "mouse" }));
    move(1);
    vi.advanceTimersByTime(299);
    expect(root.hasAttribute("data-zen-bar")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(root.hasAttribute("data-zen-bar")).toBe(true);
    move(400);
    expect(root.hasAttribute("data-zen-bar")).toBe(false);
  } finally {
    vi.useRealTimers();
  }

  // Section: a pointer that rests on it brings the bar back over the window, and leaving it sends it away.
  // The 300 ms is counted from the page receiving the move, which a busy runner can deliver late, so
  // every rest waits for its move to reach the page first, and a bar that stays away fails with the
  // events the page saw. The runner scales the page, so a move to y 1 arrives as about 1.1.
  const seen: { type: string; y: number; zen: boolean }[] = [];
  const watch = (event: Event) => {
    seen.push({
      type: event.type,
      y: (event as PointerEvent).clientY,
      zen: root.hasAttribute("data-zen"),
    });
  };
  document.addEventListener("pointermove", watch);
  root.addEventListener("pointerleave", watch);
  const restAtTopEdge = async () => {
    seen.length = 0;
    await pointerAt(1);
    await expect
      .poll(() => seen.some((e) => e.type === "pointermove" && e.y <= 4) || "no top-edge move", {
        timeout: 5000,
      })
      .toBe(true);
  };
  const barComes = (comes: boolean) =>
    expect
      .poll(() => root.hasAttribute("data-zen-bar") === comes || JSON.stringify(seen))
      .toBe(true);
  await restAtTopEdge();
  await barComes(true);
  await expect.poll(shown).toBe(true);
  expect(zenButton()?.getAttribute("aria-label")).toBe("Zen mode");
  expect(zenButton()?.getAttribute("aria-pressed")).toBe("true");
  // Section: a Mac's menu bar dropping over the top edge takes the pointer out of the window there;
  // that is not leaving the bar, but a leave below its reach is.
  const leaveAt = (clientY: number) =>
    root.dispatchEvent(new PointerEvent("pointerleave", { clientY, pointerType: "mouse" }));
  leaveAt(0);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(root.hasAttribute("data-zen-bar")).toBe(true);
  leaveAt(400);
  await expect.poll(() => root.hasAttribute("data-zen-bar")).toBe(false);
  // The same leave during a rest keeps the rest running, so the bar still returns.
  await restAtTopEdge();
  leaveAt(0);
  await barComes(true);
  await pointerAt(400);
  await barComes(false);
  await expect.poll(shown).toBe(false);

  // Section: the switch's off, from Settings, leaves Zen and removes the button.
  await restAtTopEdge();
  await barComes(true);
  await expect.poll(shown).toBe(true);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Appearance", exact: true }));
  const row = () => document.querySelector<HTMLElement>('[data-setting="zen-mode-offered"]');
  await expect
    .poll(() => row()?.querySelector('[role="switch"]')?.getAttribute("aria-checked"))
    .toBe("true");
  await userEvent.click(page.getByRole("switch", { name: "Zen mode", exact: true }));
  await expect.poll(() => saved.zenOffered).toBe(false);
  expect(saved.zen).toBe(false);
  await expect.poll(() => root.hasAttribute("data-zen")).toBe(false);
  // Settings folds the rails itself while it is open, so the Zen fold shows only once it closes.
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => root.hasAttribute("data-rails-folded")).toBe(false);
  await expect.poll(() => bar()?.querySelector("[data-topbar-actions]") !== null).toBe(true);
  expect(zenButton()).toBeNull();
});
