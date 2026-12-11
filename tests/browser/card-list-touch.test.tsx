import type { InvokeResponse } from "@shared/ipc";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack } from "./stack";
import { openWindow } from "./window";

// Source: the goal that on a device with no fine pointer and no hover a card
// list row's Put aside and Done are shown before a tap can press them. No
// pointer rests on a row there, so buttons shown only under one stayed hidden
// under the row's time while a tap where the time read still pressed them.
const ROWS = [
  {
    title: "Which payment methods should the first release take?",
    task: "Plan the payments work",
  },
  { title: "The docs site is updated", task: "Update the docs site", note: true },
] as const;

const FINE_OR_HOVER = "(any-pointer: fine), (any-hover: hover)";

/**
 * The device's answer to `FINE_OR_HOVER`, the query `useTouchOnly` asks. It is
 * set here rather than by Chromium's touch emulation: on a Linux runner a page
 * whose touch emulation is turned off goes on answering that no fine pointer
 * or hover exists, and the run's files share that one page, so every later
 * file lost its key strips. This answer lives in this file's own frame and
 * leaves with it.
 */
class DeviceAnswer extends EventTarget {
  readonly media = FINE_OR_HOVER;
  onchange = null;
  matches = false;
  addListener(listener: () => void) {
    this.addEventListener("change", listener);
  }
  removeListener(listener: () => void) {
    this.removeEventListener("change", listener);
  }
  answer(fineOrHover: boolean) {
    this.matches = fineOrHover;
    this.dispatchEvent(new Event("change"));
  }
}

const rows = () => [
  ...document.querySelectorAll<HTMLElement>('[data-card-list-resting] [role="option"]'),
];

/** The opacity a person sees: the element's own times every ancestor's. */
function seen(element: Element): number {
  let value = 1;
  for (let at: Element | null = element; at; at = at.parentElement)
    value *= Number(getComputedStyle(at).opacity);
  return value;
}

/** What a row draws at its end, and what a tap on its time's place presses. */
function endOf(row: HTMLElement) {
  const quick = row.querySelector<HTMLElement>("[data-list-row-quick]");
  const time = row.querySelector<HTMLElement>("[data-list-row-time]");
  if (!quick || !time) throw new Error("A card's row drew no time or quick actions");
  const box = time.getBoundingClientRect();
  const pressed = document
    .elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    ?.closest("button");
  const done = row.querySelector("[data-answer-done-control]");
  return {
    quick: getComputedStyle(quick).opacity,
    time: getComputedStyle(time).opacity,
    pressed: pressed?.closest("[data-list-row-quick]") === quick ? "a quick action" : "other",
    pressedSeen: pressed ? seen(pressed) : 0,
    doneSeen: done ? seen(done) : null,
  };
}

test("on a device with no fine pointer and no hover a list row shows Put aside and Done at rest", async () => {
  const device = new DeviceAnswer();
  const browserMatchMedia = globalThis.matchMedia;
  globalThis.matchMedia = (query: string) =>
    query === FINE_OR_HOVER
      ? (device as unknown as MediaQueryList)
      : browserMatchMedia.call(globalThis, query);
  try {
    await page.viewport(402, 874);
    const seeded = subscribed(await seededHome({ rows: ROWS }));
    const prefs = seeded["inf:shell:preferences"] as InvokeResponse<"inf:shell:preferences">;
    const home = {
      ...seeded,
      "inf:shell:preferences": {
        ...prefs,
        appearance: { ...prefs.appearance, cardView: "list" as const },
      },
    };
    const bridge = fakeBridge(home);
    answerStack(bridge, home);
    await openWindow(bridge);
    await expect.poll(() => rows().length).toBe(ROWS.length);
    // The page's pointer stays where the last file left it; on a row it would show that row's actions.
    const title = document.querySelector<HTMLElement>("[data-card-list-title]");
    if (!title) throw new Error("The list drew no head");
    await userEvent.hover(title);

    // A tap where the time read lands on a quick action, which is now drawn in full.
    await expect
      .poll(() => rows().map(endOf))
      .toEqual([
        { quick: "1", time: "0", pressed: "a quick action", pressedSeen: 1, doneSeen: null },
        { quick: "1", time: "0", pressed: "a quick action", pressedSeen: 1, doneSeen: 1 },
      ]);

    // A computer's pointer brings them in itself: with a fine pointer or hover the rows rest quiet again.
    device.answer(true);
    await expect
      .poll(() => rows().map((row) => ({ quick: endOf(row).quick, time: endOf(row).time })))
      .toEqual([
        { quick: "0", time: "1" },
        { quick: "0", time: "1" },
      ]);
    expect([...new Set(bridge.unanswered)]).toEqual([]);
  } finally {
    globalThis.matchMedia = browserMatchMedia;
  }
});
