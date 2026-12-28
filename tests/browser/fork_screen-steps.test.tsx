import * as m from "@shared/i18n/messages.generated";
import type { WindowRunAnswer } from "@shared/windowRun";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { BROWSER_ID, MIC_ID, PLAIN_ID } from "../fixtures/fork_screenSteps";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { stageAtRest } from "./stack";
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
    .querySelector('[data-card-layer] [data-stage-entry="shown"]:not([aria-hidden])')
    ?.getAttribute("data-stage-entry-id");
const SHOWN = '[data-card-layer] [data-stage-entry="shown"]:not([aria-hidden])';
const head = () => document.querySelector(`${SHOWN} [data-card-screen-step]`)?.textContent ?? null;
const position = () =>
  document.querySelector(`${SHOWN} [data-card-screen-step-position]`)?.textContent;

test("the Screen steps command pages through only the marked cards, Escape returns to every card, and the Settings switch off refuses it", async () => {
  const bridge = fakeBridge(subscribed(await seededHome()));
  bridge.answer("inf:keyboard:run-answer", { ok: true });
  bridge.answer("inf:devices:own-name", { name: "MacBook" });
  bridge.answer("inf:cards:seen-update", { ok: true });
  bridge.answer("inf:app:open-external", { ok: true });
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => shownTitle()).not.toBeNull();
  await stageAtRest();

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
      await expect.poll(() => shownTitle()).toBeTruthy();
      seen.push(shownTitle() ?? "");
      await run(`next-${seen.length}-${Math.random()}`, "cards.next");
      await stageAtRest();
    }
    return seen;
  };
  expect((await everyId()).sort()).toEqual([BROWSER_ID, MIC_ID, PLAIN_ID].sort());

  expect(await run("queue", "cards.screen-steps")).toEqual({ ran: true, message: "ran" });
  await expect.poll(shownTitle).toBe(MIC_ID);
  expect(head()).toContain(m.cardScreenStep({ where: "MacBook" }));
  expect(position()).toBe(m.cardScreenStepsBanner({ position: "1", count: "2" }));
  // Open sends the pane's exact address, so the link reaches the part of Settings the step names.
  const openPane = [...document.querySelectorAll<HTMLButtonElement>(`${SHOWN} button`)].find(
    (button) => button.textContent === m.cardScreenStepOpenPane(),
  );
  expect(openPane).toBeDefined();
  openPane?.click();
  await expect.poll(() => bridge.requests("inf:app:open-external").length).toBe(1);
  expect(bridge.requests("inf:app:open-external")[0]?.[0]).toBe(
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  );

  await run("page", "cards.next");
  await expect.poll(shownTitle).toBe(BROWSER_ID);
  expect(head()).toContain(m.cardScreenStep({ where: m.cardScreenStepWhereBrowser() }));
  expect(position()).toBe(m.cardScreenStepsBanner({ position: "2", count: "2" }));

  // The unmarked card is held back while the queue pages, and Escape brings it back.
  await run("page-again", "cards.next");
  await expect.poll(shownTitle).toBe(MIC_ID);
  await userEvent.keyboard("{Escape}");
  await expect.poll(position).toBeUndefined();
  expect((await everyId()).sort()).toEqual([BROWSER_ID, MIC_ID, PLAIN_ID].sort());

  // Section: with the Settings switch off, the command is refused in words and no card is marked.
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.setState({ screenSteps: false });
  expect(await run("off", "cards.screen-steps")).toEqual({
    ran: false,
    message: m.refuseScreenStepsOff(),
  });
  expect(document.querySelector("[data-card-screen-step]")).toBeNull();
});
