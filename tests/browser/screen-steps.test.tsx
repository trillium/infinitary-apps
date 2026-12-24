import * as m from "@shared/i18n/messages.generated";
import type { WindowRunAnswer } from "@shared/windowRun";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { BROWSER_TITLE, MIC_TITLE, PLAIN_TITLE } from "../fixtures/screenSteps";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * The captain's ask under FORK-1511 ("a queue so that cards that have user
 * interface interactions can be handled by me and an interactive agent one by
 * one"): a card that needs their screen says so in its head, the Screen steps
 * command, asked as Talon's key or `window run` asks it, pages through only
 * those cards, the MacBook's before the task browser's, and Escape returns to
 * every card.
 */

const shownTitle = () =>
  document
    .querySelector(
      '[data-card-layer] [data-stage-entry="shown"]:not([aria-hidden]) [role="region"]',
    )
    ?.getAttribute("aria-label");
const head = () => document.querySelector("[data-card-screen-step]")?.textContent ?? null;
const position = () => document.querySelector("[data-card-screen-step-position]")?.textContent;

test("the Screen steps command pages through only the marked cards, and Escape returns to every card", async () => {
  const bridge = fakeBridge(await seededHome());
  bridge.answer("inf:keyboard:run-answer", { ok: true });
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => shownTitle()).not.toBeNull();

  const run = async (id: string, command: string): Promise<WindowRunAnswer> => {
    bridge.push("inf:keyboard:run-asked", { id, ask: { kind: "run", command } });
    await expect
      .poll(() => bridge.requests("inf:keyboard:run-answer").filter(([got]) => got === id).length)
      .toBe(1);
    return bridge
      .requests("inf:keyboard:run-answer")
      .find(([got]) => got === id)?.[1] as WindowRunAnswer;
  };

  // The unmarked card shows no tag, whichever card is in front of the stack.
  const everyId = async () => {
    const seen: string[] = [];
    for (let step = 0; step < 3; step += 1) {
      seen.push(shownTitle() ?? "");
      await run(`next-${seen.length}-${Math.random()}`, "cards.next");
    }
    return seen;
  };
  expect((await everyId()).sort()).toEqual([BROWSER_TITLE, MIC_TITLE, PLAIN_TITLE].sort());

  expect(await run("queue", "cards.screen-steps")).toEqual({ ran: true, message: "ran" });
  await expect.poll(shownTitle).toBe(MIC_TITLE);
  expect(head()).toContain(m.cardScreenStep({ where: "MacBook" }));
  expect(position()).toBe(m.cardScreenStepsBanner({ position: "1", count: "2" }));
  expect(document.body.textContent).toContain(m.cardScreenStepOpenPane());

  await run("page", "cards.next");
  await expect.poll(shownTitle).toBe(BROWSER_TITLE);
  expect(head()).toContain(m.cardScreenStep({ where: "task browser" }));
  expect(position()).toBe(m.cardScreenStepsBanner({ position: "2", count: "2" }));

  // The unmarked card is held back while the queue pages, and Escape brings it back.
  await run("page-again", "cards.next");
  await expect.poll(shownTitle).toBe(MIC_TITLE);
  await userEvent.keyboard("{Escape}");
  await expect.poll(position).toBeUndefined();
  expect((await everyId()).sort()).toEqual([BROWSER_TITLE, MIC_TITLE, PLAIN_TITLE].sort());
});

test("the command is refused in words while the window shows the Settings switch off", async () => {
  const bridge = fakeBridge(await seededHome());
  bridge.answer("inf:keyboard:run-answer", { ok: true });
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => shownTitle()).not.toBeNull();
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.setState({ screenSteps: false });
  bridge.push("inf:keyboard:run-asked", {
    id: "off",
    ask: { kind: "run", command: "cards.screen-steps" },
  });
  await expect
    .poll(() => bridge.requests("inf:keyboard:run-answer").find(([got]) => got === "off")?.[1])
    .toEqual({ ran: false, message: m.refuseScreenStepsOff() });
  expect(document.querySelector("[data-card-screen-step]")).toBeNull();
});
