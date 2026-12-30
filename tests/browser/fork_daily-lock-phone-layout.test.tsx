import type { ThisMac } from "@shared/devices";
import * as m from "@shared/i18n/messages.generated";
import { IN_BROWSER_ATTRIBUTE, PLATFORM_ATTRIBUTE } from "@shared/platform";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, shownEntry } from "./stack";
import { openWindow } from "./window";

/**
 * FORK-1661, the plan's "every Infinitary window" shows only the cover while the day
 * is unconfirmed (docs/daily-lock.md). A phone's browser draws the phone layout, whose
 * Home, tabs and message box are the whole window, so the lock holds those back too.
 */

const PHONE = { width: 393, height: 852 };
const TITLE = "Merge the login fix";
const PAIRED: ThisMac = {
  role: "view",
  name: "Studio Mac",
  address: "localhost:47624",
  joinedAt: 0,
  contact: "in-reach",
  readOnly: null,
  heardAt: 1,
  caughtUp: 0,
};

const confirm = () => page.getByRole("button", { name: m.dailyLockConfirm() });

test("a phone's browser shows only the cover while the day is unconfirmed, then its Home", async () => {
  document.documentElement.setAttribute(PLATFORM_ATTRIBUTE, "darwin");
  document.documentElement.setAttribute(IN_BROWSER_ATTRIBUTE, "");
  const home = subscribed(await seededHome({ titles: [TITLE] }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:devices:this-mac", PAIRED);
  bridge.answer("inf:browsers:notifications-here", () => ({ state: "on" }));
  const locked = {
    on: true,
    locked: true,
    confirmed: false,
    day: "2026-12-24",
    nextChangeAt: Date.now() + 3_600_000,
  };
  bridge.answer("inf:daily-lock:get", locked);
  bridge.answer("inf:daily-lock:confirm", { ...locked, locked: false, confirmed: true });
  await page.viewport(PHONE.width, PHONE.height);
  await openWindow(bridge);

  await expect.element(confirm()).toBeVisible();
  expect(document.body.textContent).not.toContain(TITLE);
  expect(document.querySelector('[role="tab"]')).toBeNull();
  expect(document.querySelector("textarea, input")).toBeNull();

  await userEvent.click(confirm());
  await expect.poll(() => document.querySelector("[data-daily-lock]")).toBeNull();
  await expect
    .element(page.getByRole("tab", { name: m.phoneTabHome(), exact: true }))
    .toHaveAttribute("aria-selected", "true");
  await expect
    .poll(() => shownEntry()?.querySelector("[data-card-title]")?.textContent)
    .toBe(TITLE);
});
