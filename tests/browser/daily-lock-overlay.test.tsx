import { CARD_OVERLAY_ATTRIBUTE } from "@shared/cardOverlay";
import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { answerStack } from "./stack";
import { openWindow } from "./window";

/**
 * FORK-1661, the plan's "every Infinitary window" shows only the cover while the day
 * is unconfirmed (docs/daily-lock.md): the card overlay is one, so it draws the cover
 * over its waiting card and tells main it is ready, so it shows without main's wait.
 */

const TITLE = "Merge the login fix";

test("the card overlay opens on the cover, with no card, and is ready at once", async () => {
  const home = await seededHome({ titles: [TITLE] });
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  const locked = {
    on: true,
    locked: true,
    confirmed: false,
    day: "2026-12-24",
    nextChangeAt: Date.now() + 3_600_000,
  };
  bridge.answer("inf:daily-lock:get", locked);
  bridge.answer("inf:daily-lock:confirm", { ...locked, locked: false, confirmed: true });
  bridge.answer("inf:overlay:start", { cardId: null });
  bridge.answer("inf:overlay:ready", { ok: true });
  bridge.answer("inf:overlay:pointer", { ok: true });
  bridge.answer("inf:overlay:wide", { ok: true });
  bridge.answer("inf:overlay:hide", { ok: true });
  document.documentElement.setAttribute(CARD_OVERLAY_ATTRIBUTE, "");
  await page.viewport(592, 900);
  await openWindow(bridge);
  // Asked first: the panel draws unrevealed until it says it is ready, and past the wait it says so anyway.
  await expect.poll(() => bridge.requests("inf:overlay:ready").length, { timeout: 2_000 }).toBe(1);
  await expect.element(page.getByRole("button", { name: m.dailyLockConfirm() })).toBeVisible();
  expect(document.body.textContent).not.toContain(TITLE);

  // Escape sends the overlay away and confirms nothing; Return opens it.
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => bridge.requests("inf:overlay:hide").length).toBe(1);
  expect(bridge.requests("inf:daily-lock:confirm")).toEqual([]);
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => document.querySelector("[data-daily-lock]")).toBeNull();
  expect(bridge.requests("inf:daily-lock:confirm")).toHaveLength(1);
});
