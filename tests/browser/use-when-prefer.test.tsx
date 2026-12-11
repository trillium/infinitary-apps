import type { AccountView } from "@shared/accounts";
import type { UseWhenStates } from "@shared/accountUseWhen";
import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { shown } from "./devicesTab";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * FORK-223's part rules-settings (docs/use-when.md, "In Settings"): the row
 * menu's Prefer for crew work, which holds until switched back, and its for an hour item, the way
 * back to the rules, and Why this account naming the rule that skipped an
 * account, a preferred one included. Every menu item and button is reached
 * by focus and the arrow keys and pressed with Enter.
 */

const held = (agents: number, preferred: boolean): UseWhenStates[string] => ({
  ok: false,
  by: { k: "agents", max: 3 },
  agents,
  preferred,
});

const account = (id: string, label: string, pinned: boolean): AccountView => ({
  id,
  providerId: "openai-codex",
  kind: "subscription_oauth",
  label,
  enabled: true,
  connected: true,
  pinned,
  createdAt: Date.now() - 86_400_000,
});

/** Opens a row's menu and walks to an item with the arrow keys, leaving it focused. */
async function focusMenuItem(label: string, item: string) {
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
}

test("the row menu prefers an account for an hour or until switched back, a preferred row offers the way back, and Why names the rule that skipped it", async () => {
  const state: UseWhenStates = {
    work: { ok: true, agents: 0, preferred: false },
    busy: held(3, false),
  };
  let pinned: string | null = null;
  const preferEnds: Record<string, number> = {};
  const bridge = fakeBridge(freshHome());
  bridge.answer("inf:accounts:list", () => [
    account("work", "Work", pinned === "work"),
    account("busy", "Busy", pinned === "busy"),
  ]);
  bridge.answer("inf:accounts:custom:list", []);
  bridge.answer("inf:quota:snapshot", {
    generatedAt: new Date().toISOString(),
    fetchedAt: Date.now(),
    providers: [],
  });
  bridge.answer("inf:quota:opened", null);
  bridge.answer("inf:accounts:use-when:read", () => ({
    rules: { busy: { use: "rules", when: [{ k: "agents", max: 3 }] } },
    preferEnds,
    state: {
      ...state,
      ...(pinned === "busy" ? { busy: held(3, true) } : {}),
    },
  }));
  bridge.answer("inf:accounts:pin", (_provider, accountId, _device, preferFor) => {
    pinned = accountId;
    if (accountId && preferFor === "hour") preferEnds[accountId] = Date.now() + 3_600_000;
    else for (const key of Object.keys(preferEnds)) delete preferEnds[key];
    return { ok: true };
  });
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));
  await shown('[data-use-when-line="work"]');

  // Section: both ends of Prefer for crew work are in the menu, and for an hour sends its end.
  await focusMenuItem("Work", "prefer-hour");
  expect(document.querySelector('[data-menu-item="prefer"]')).not.toBeNull();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => bridge.requests("inf:accounts:pin").length).toBe(1);
  expect(bridge.requests("inf:accounts:pin")[0]).toEqual(["openai-codex", "work", null, "hour"]);

  // Section: the preferred row says when it ends and offers the way back, which sends no account.
  const preferred = () => document.querySelector<HTMLElement>('[data-use-when-preferred="work"]');
  await expect.poll(preferred).not.toBeNull();
  expect(preferred()?.textContent).toMatch(/\d/);
  const back = preferred()?.querySelector("button");
  expect(back?.textContent).toBe(m.settingsUseWhenSwitchBack());
  back?.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => bridge.requests("inf:accounts:pin").length).toBe(2);
  expect(bridge.requests("inf:accounts:pin")[1]).toEqual(["openai-codex", null]);
  await expect.poll(preferred).toBeNull();

  // Section: the plain switch holds until switched back and the row says there is no end.
  await focusMenuItem("Work", "prefer");
  await userEvent.keyboard("{Enter}");
  // A switch leaves the menu open, so the keys close it before the next row opens its own.
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => bridge.requests("inf:accounts:pin").length).toBe(3);
  expect(bridge.requests("inf:accounts:pin")[2]).toEqual(["openai-codex", "work"]);
  await expect.poll(preferred).not.toBeNull();
  expect(preferred()?.textContent).toContain(m.settingsUseWhenPreferSwitched());

  // Section: Why this account names the rule that skipped the full account.
  await focusMenuItem("Busy", "why-account");
  await userEvent.keyboard("{Enter}");
  const why = () => document.querySelector<HTMLElement>('[data-use-when-why="busy"]');
  await expect.poll(why).not.toBeNull();
  expect(why()?.textContent).toContain("Skipped: its limit of 3 agents at once is reached.");
  document.querySelector<HTMLElement>('[data-use-when-why="busy"] button')?.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(why).toBeNull();

  // Section: a preferred account that is full is still skipped, so its Why names the cap.
  await focusMenuItem("Busy", "prefer-hour");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => bridge.requests("inf:accounts:pin").length).toBe(4);
  await focusMenuItem("Busy", "why-account");
  await userEvent.keyboard("{Enter}");
  await expect.poll(why).not.toBeNull();
  expect(why()?.textContent).toContain("its limit of 3 agents at once is reached");
  expect(why()?.textContent).not.toContain(m.settingsUseWhenWhyPreferred());
});
