import type { Appearance, ShellPreferences } from "@shared/preferences";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inShown, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

// FORK-1560, the captain: "The card title and stuff don't need to remain at the top once we scroll down and the bottom
// notification area ... doesn't need to be there either", with "a better job of preserving the workable area". The
// approved plan's numbers are for their 1,571 x 985 window, where the words grow from about 650 px to about 967 px.

const TITLES: [string, string] = ["Compare the two launch plans", "Pick the release window"];
const PARTS = 60;

const body = () => inShown("[data-card-body]");
const frame = () => inShown("[data-card-body] iframe") as HTMLIFrameElement;

/**
 * Where the body's page starts in the window. The page draws whole and never reflows as the card grows, so each of its
 * lines moves exactly as its frame does.
 */
const linesTop = () => frame().getBoundingClientRect().top;

const away = () => document.documentElement.hasAttribute("data-card-bars-away");

const seen = (selector: string) => {
  const element = document.querySelector<HTMLElement>(selector);
  return element !== null && element.checkVisibility({ visibilityProperty: true });
};

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Scrolls as a trackpad does, in small steps, and returns how far any line moved beyond the scroll itself. */
async function scrollBy(distance: number): Promise<number> {
  const step = Math.sign(distance) * 12;
  let moved = 0;
  for (let gone = 0; Math.abs(gone) < Math.abs(distance); gone += step) {
    const before = linesTop();
    const from = body().scrollTop;
    body().scrollTop += step;
    await nextFrame();
    await nextFrame();
    moved = Math.max(moved, Math.abs(linesTop() - (before - (body().scrollTop - from))));
  }
  return moved;
}

test("a maximized card gives its bars' room to the words as it is read down, without moving a line", {
  timeout: 90000,
}, async () => {
  const home = subscribed(await seededHome({ titles: TITLES, parts: PARTS }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  const read = home["inf:settings:appearance:get"] as Appearance;
  let appearance: Appearance = { ...read, defaultCardSize: "maximized" };
  const prefs = home["inf:shell:preferences"] as ShellPreferences;
  bridge.answer("inf:settings:appearance:get", () => appearance);
  bridge.answer("inf:shell:preferences", () => ({ ...prefs, appearance }));
  bridge.answer("inf:settings:appearance:set", (next) => {
    appearance = next as Appearance;
    return appearance;
  });
  bridge.answer("inf:window:control", { maximized: false });
  await page.viewport(1571, 985);
  await openWindow(bridge);
  // These readings are of one column; two columns, on by default, have their own tests (fork_card-reading-room-columns).
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.setState({ magazineColumns: false });
  await showCard(TITLES[0]);
  await bodyDrawn(TITLES[0]);
  await expect.poll(() => body().scrollHeight).toBeGreaterThan(2_000);
  await stageAtRest();
  await nextFrame();
  await nextFrame();

  // Section: at rest every bar is up, and the title is the first thing in the body.
  expect(away()).toBe(false);
  expect(body().querySelector("[data-card-title]")).not.toBeNull();
  // Section: where scroll bars take room, the title block keeps the body's width and adds no sideways scroll.
  document.documentElement.setAttribute("data-bars-take-room", "");
  await nextFrame();
  await nextFrame();
  try {
    expect(body().scrollWidth).toBe(body().clientWidth);
  } finally {
    document.documentElement.removeAttribute("data-bars-take-room");
  }
  const rest = body().clientHeight;
  // At rest the title's lines take the top of the body, so the words have that much less than the body does.
  const words = rest - inShown("[data-card-scroll-lead]").offsetHeight;
  const bodyFrame = frame();
  const pageHeight = bodyFrame.getBoundingClientRect().height;
  expect(seen("[data-topbar] button")).toBe(true);
  expect(seen("[data-card-head]")).toBe(true);

  // Section: scrolling down takes the bars away and the card runs from 8 px under the top to 8 px above the foot.
  expect(await scrollBy(300)).toBeLessThan(1);
  expect(away()).toBe(true);
  const surface = inShown("[data-card-surface]").getBoundingClientRect();
  expect(Math.round(surface.top)).toBe(8);
  expect(Math.round(surface.bottom)).toBe(985 - 8);
  const gained = body().clientHeight - rest;
  // With the thread column open beside a wide maximized card its buttons sit in that column, so at rest the
  // words already start higher than the old layout; the bars still hand the body their room and the words
  // reach 967 px.
  expect(gained).toBeGreaterThan(100);
  expect(body().clientHeight - words).toBeGreaterThan(150);
  expect(body().clientHeight).toBeGreaterThan(900);
  expect(seen("[data-topbar] button")).toBe(false);
  expect(seen("[data-card-head]")).toBe(false);
  expect(seen("[data-card-pager]")).toBe(false);
  expect(seen("[data-card-actions] button")).toBe(true);
  expect(frame()).toBe(bodyFrame);
  expect(frame().getBoundingClientRect().height).toBe(pageHeight);

  // Section: a page up steps no further than the body shows with the bars back.
  await scrollBy(1_200);
  const from = body().scrollTop;
  inShown("[data-card-body]").closest<HTMLElement>("[data-stage-entry]")?.focus();
  const line = linesTop();
  await userEvent.keyboard("{PageUp}");
  await expect.poll(() => body().scrollTop).toBeLessThan(from);
  await expect.poll(away).toBe(false);
  await nextFrame();
  // The step is all the words move: the bars coming back over them shifts no line.
  expect(Math.abs(linesTop() - line - (from - body().scrollTop))).toBeLessThan(1);
  expect(from - body().scrollTop).toBeLessThanOrEqual(Math.round(rest * 0.875) + 1);

  // Section: scrolling up brings every bar back, again with no line moving.
  await scrollBy(400);
  expect(away()).toBe(true);
  expect(await scrollBy(-60)).toBeLessThan(1);
  expect(away()).toBe(false);
  expect(seen("[data-card-head]")).toBe(true);
  expect(body().clientHeight).toBe(rest);

  // Section: the pointer resting on the top edge and the command bring them back too.
  await scrollBy(200);
  expect(away()).toBe(true);
  window.dispatchEvent(new PointerEvent("pointermove", { clientX: 700, clientY: 2 }));
  await expect.poll(away).toBe(false);
  bridge.push("inf:keyboard:command", { command: "cards.bars" });
  await expect.poll(away).toBe(true);
  bridge.push("inf:keyboard:command", { command: "cards.bars" });
  await expect.poll(away).toBe(false);

  // Section: while a call is on the bars stay, holding its Mute and End (docs/live-voice.md).
  const { useCallStore } = await import("../../src/renderer/src/call/callController");
  useCallStore.setState({ state: "live", liveAt: Date.now() });
  await nextFrame();
  await scrollBy(200);
  expect(away()).toBe(false);
  useCallStore.setState({ state: "idle", liveAt: null });
  await nextFrame();

  // Section: a jump up ends with its place in sight under the bars that come back.
  await scrollBy(1_200);
  expect(away()).toBe(true);
  const { revealInCard } = await import("../../src/renderer/src/cards/RevisionNavigation");
  // A place in the card's page 600 px above the reading edge.
  const target = body().getBoundingClientRect().top - linesTop() - 600;
  const before = body().scrollTop;
  revealInCard(frame(), target);
  await expect.poll(() => body().scrollTop).toBeLessThan(before - 400);
  expect(away()).toBe(false);
  await expect
    .poll(() => linesTop() + target - body().getBoundingClientRect().top)
    .toBeGreaterThanOrEqual(0);

  // Section: another card starts with every bar.
  await scrollBy(200);
  expect(away()).toBe(true);
  bridge.push("inf:keyboard:command", { command: "cards.next" });
  await expect.element(page.getByRole("region", { name: TITLES[1], exact: true })).toBeVisible();
  expect(away()).toBe(false);
  await stageAtRest();

  // Section: with More room for cards off, the title stays out of the body and nothing steps aside.
  bridge.push("inf:keyboard:command", { command: "cards.room" });
  await expect.poll(() => appearance.cardsRoom).toBe(false);
  await expect.poll(() => body().querySelector("[data-card-title]")).toBeNull();
  await bodyDrawn(TITLES[1]);
  await scrollBy(300);
  expect(away()).toBe(false);
  expect(seen("[data-topbar] button")).toBe(true);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
