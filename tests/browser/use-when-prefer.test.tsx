import type { AccountView } from "@shared/accounts";
import type { AccountUseWhen, UseWhenStates } from "@shared/accountUseWhen";
import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { shown } from "./devicesTab";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Use when on every account row (FORK-223's part rules-settings, the
 * captain's approved plan; docs/use-when.md, "In Settings"): the line under a
 * row with the editor behind it, the row's tag, how many agents work on it,
 * Prefer for crew work's two ends, the way back to the rules and Why this
 * account. Every step here is a key press.
 */

const account = (id: string, label: string, extra: Partial<AccountView> = {}): AccountView => ({
  id,
  providerId: "openai-codex",
  kind: "subscription_oauth",
  label,
  enabled: true,
  connected: true,
  pinned: false,
  createdAt: Date.now() - 86_400_000,
  ...extra,
});

const WORK = account("work", "Work");
const SPARE = account("spare", "Spare");
const BUSY = account("busy", "Busy");

/** Eleven at night, the next time it comes round, in this computer's time. */
function nextElevenPm(): number {
  const at = new Date();
  at.setHours(23, 0, 0, 0);
  if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
  return at.getTime();
}

const SPARE_RULE: AccountUseWhen = {
  use: "rules",
  when: [
    { k: "hours", from: 23, to: 7, days: "every" },
    { k: "keep", pct: 40 },
  ],
};
const BUSY_RULE: AccountUseWhen = { use: "rules", when: [{ k: "agents", max: 3 }] };

const line = (id: string) => document.querySelector<HTMLElement>(`[data-use-when-line="${id}"]`);
const tag = (id: string) =>
  document.querySelector<HTMLElement>(`[data-account-row="${id}"] [data-use-when-tag]`);

async function menuItem(label: string, item: string) {
  const actions = page.getByRole("button", {
    name: m.settingsSubscriptionsRowActions({ account: label }),
    exact: true,
  });
  (actions.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  const entry = () => document.querySelector<HTMLElement>(`[data-menu-item="${item}"]`);
  await expect.poll(entry).not.toBeNull();
  for (let step = 0; step < 30 && document.activeElement !== entry(); step++)
    await userEvent.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(entry());
  return entry() as HTMLElement;
}

test("the row menu prefers an account for an hour, a preferred row offers the way back, and Why this account names the rule that skipped it", async () => {
  const state: UseWhenStates = {
    work: { ok: true, agents: 0, preferred: false },
    busy: { ok: false, by: { k: "agents", max: 3 }, agents: 3, preferred: false },
  };
  let pinned: string | null = null;
  const preferEnds: Record<string, number> = {};
  const bridge = fakeBridge(freshHome());
  bridge.answer("inf:accounts:list", () => [
    { ...WORK, pinned: pinned === "work" },
    { ...BUSY, pinned: pinned === "busy" },
  ]);
  bridge.answer("inf:accounts:custom:list", []);
  bridge.answer("inf:quota:snapshot", {
    generatedAt: new Date().toISOString(),
    fetchedAt: Date.now(),
    providers: [],
  });
  bridge.answer("inf:quota:opened", null);
  bridge.answer("inf:accounts:use-when:read", () => ({
    rules: { busy: BUSY_RULE },
    preferEnds,
    state,
  }));
  bridge.answer("inf:accounts:pin", (_provider, accountId, _device, preferFor) => {
    pinned = accountId;
    if (accountId && preferFor === "hour") preferEnds[accountId] = Date.now() + 3_600_000;
    else delete preferEnds.work;
    return { ok: true };
  });
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));
  await shown('[data-use-when-line="work"]');

  // Section: both ends of Prefer for crew work are in the menu, and for an hour sends its end.
  const hour = await menuItem("Work", "prefer-hour");
  expect(document.querySelector('[data-menu-item="prefer-switched"]')).not.toBeNull();
  expect(hour.textContent).toContain(m.settingsUseWhenMenuPreferHour());
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => bridge.requests("inf:accounts:pin").length).toBe(1);
  expect(bridge.requests("inf:accounts:pin")[0]).toEqual(["openai-codex", "work", null, "hour"]);

  // Section: the preferred row says when crew work stops starting there and offers the way back.
  const preferred = () => document.querySelector<HTMLElement>('[data-use-when-preferred="work"]');
  await expect.poll(preferred).not.toBeNull();
  expect(preferred()?.textContent).toMatch(/Crew work starts here until \d{1,2}(:\d{2})?\s?[AP]M/);
  await userEvent.click(
    page.getByRole("button", { name: m.settingsUseWhenSwitchBack(), exact: true }),
  );
  await expect.poll(() => bridge.requests("inf:accounts:pin").length).toBe(2);
  expect(bridge.requests("inf:accounts:pin")[1]).toEqual(["openai-codex", null]);
  await expect.poll(preferred).toBeNull();

  // Section: Why this account names the rule that skipped the full account.
  await menuItem("Busy", "why-account");
  await userEvent.keyboard("{Enter}");
  const why = () => document.querySelector<HTMLElement>('[data-use-when-why="busy"]');
  await expect.poll(why).not.toBeNull();
  expect(why()?.textContent).toContain("Skipped: its limit of 3 agents at once is reached.");
});
