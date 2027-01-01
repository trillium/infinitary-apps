import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { inShown, stageAtRest } from "./stack";
import { openWindow } from "./window";

// FORK-1560's approved plan: More room for cards "covers live cards, past cards and task records".

const TITLE = "Compare the two launch plans";
const body = () => inShown("[data-card-body]");
const away = () => document.documentElement.hasAttribute("data-card-bars-away");
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const seen = (selector: string) => {
  const element = document.querySelector<HTMLElement>(selector);
  return element?.checkVisibility({ visibilityProperty: true }) ?? false;
};
/** The first words in the body, as far down the window as they are drawn. */
const lineTop = () => {
  const lead = body().querySelector("[data-card-lead]");
  const first = lead?.nextElementSibling ?? body().firstElementChild;
  if (!first) throw new Error("The body is empty");
  return first.getBoundingClientRect().top;
};

/**
 * Only a live card keeps its pager in its own foot (fork_zenFill.css): a past card or a record keeps the 40 px lane under
 * it that main gives it, 16 px above the window's foot, though a live card waits behind it in the stack.
 */
function expectLaneKept(): void {
  const layer = inShown("[data-card-body]").closest("[data-card-layer]");
  expect(layer?.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - 16 - 40);
  const pager = document.querySelector("[data-card-pager-lane] > div")?.getBoundingClientRect();
  if (pager) expect(pager.top).toBeGreaterThanOrEqual(layer?.getBoundingClientRect().bottom ?? 0);
}

/** Maximizes the entry shown, as a person does once it is open. */
async function maximize(): Promise<void> {
  await stageAtRest();
  await userEvent.click(inShown("[data-card-size-toggle]"));
  await stageAtRest();
}

/** `head` is the entry's own top row, which leaves with the bars; `actions` its buttons, which stay. */
async function readsDownAndBack(head: string, actions: string): Promise<void> {
  await expect.poll(() => body().scrollHeight - body().clientHeight).toBeGreaterThan(900);
  await stageAtRest();
  await nextFrame();
  await nextFrame();
  const rest = body().clientHeight;
  for (const distance of [300, -60]) {
    for (let gone = 0; gone < Math.abs(distance); gone += 12) {
      const before = lineTop();
      const from = body().scrollTop;
      body().scrollTop += Math.sign(distance) * 12;
      await nextFrame();
      await nextFrame();
      expect(Math.abs(lineTop() - before + (body().scrollTop - from))).toBeLessThan(1);
    }
    expect(away()).toBe(distance > 0);
    expect(seen("[data-topbar] button")).toBe(distance < 0);
    expect(seen(`[data-stage-entry="shown"] ${head}`)).toBe(distance < 0);
    expect(seen(`[data-stage-entry="shown"] ${actions}`)).toBe(true);
  }
  expect(body().clientHeight).toBe(rest);
}

test("a maximized past card and a task record give up their bars and take them back", {
  timeout: 45000,
}, async () => {
  const home = subscribed(await seededHome({ title: TITLE }));
  const bridge = fakeBridge(home);
  bridge.answer("inf:window:control", { maximized: false });
  await page.viewport(1571, 985);
  await openWindow(bridge);
  // These readings are of one column; two columns, on by default, have their own tests (fork_card-reading-room-columns).
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.setState({ magazineColumns: false });

  // Section: the past card, whose footer buttons stay.
  useShellStore.getState().openPastCard("card-room-past");
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  await maximize();
  // Where scroll bars take room, the past card's scrolling title keeps the body's width.
  document.documentElement.setAttribute("data-bars-take-room", "");
  await nextFrame();
  await nextFrame();
  try {
    expect(body().scrollWidth).toBe(body().clientWidth);
  } finally {
    document.documentElement.removeAttribute("data-bars-take-room");
  }
  expectLaneKept();
  await readsDownAndBack("[data-past-strip]", "[data-past-action]");

  // Section: the task record.
  useShellStore.getState().openRecord("room-record");
  await expect.poll(() => inShown("[data-record-chrome]")).toBeTruthy();
  await maximize();
  expectLaneKept();
  await readsDownAndBack("[data-record-chrome]", "[data-record-footer]");
});
