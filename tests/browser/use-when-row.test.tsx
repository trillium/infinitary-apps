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
const openLine = (id: string) =>
  document.querySelector<HTMLButtonElement>(`[data-use-when-line="${id}"] button`)?.focus();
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

test("a row's Use when line shows its rule, its tag and its agents, and Done saves the edited rule", async () => {
  const rules: Record<string, AccountUseWhen> = { spare: SPARE_RULE, busy: BUSY_RULE };
  const state: UseWhenStates = {
    work: { ok: true, agents: 0, preferred: false },
    spare: {
      ok: false,
      by: { k: "hours", from: 23, to: 7, days: "every" },
      until: nextElevenPm(),
      agents: 0,
      preferred: false,
    },
    busy: { ok: false, by: { k: "agents", max: 3 }, agents: 3, preferred: false },
  };
  const bridge = fakeBridge(freshHome());
  bridge.answer("inf:accounts:list", () => [WORK, SPARE, BUSY]);
  bridge.answer("inf:accounts:custom:list", []);
  bridge.answer("inf:quota:snapshot", {
    generatedAt: new Date().toISOString(),
    fetchedAt: Date.now(),
    providers: [],
  });
  bridge.answer("inf:quota:opened", null);
  bridge.answer("inf:accounts:use-when:read", () => ({ rules, preferEnds: {}, state }));
  bridge.answer("inf:accounts:use-when", (accountId, rule) => {
    if (rule) rules[accountId] = rule;
    else delete rules[accountId];
    return { ok: true, label: accountId };
  });
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));
  await shown('[data-use-when-line="spare"]');

  // Section: a row says its rule in a few words, what holds it now, and how many agents work on it.
  expect(line("work")?.textContent).toContain(m.settingsUseWhenAlways());
  expect(line("spare")?.textContent).toMatch(/11\s?PM.*7\s?AM.*40%/);
  expect(tag("spare")?.textContent).toMatch(/^waits for 11\s?PM$/);
  expect(tag("work")).toBeNull();
  expect(tag("busy")?.textContent).toBe("full · 3 of 3");
  expect(line("busy")?.textContent).toContain("Agents working: 3");
  expect(line("work")?.querySelector("[data-use-when-agents]")).toBeNull();

  // Section: the line opens the editor from the keyboard; Only when I say hides the conditions, and Done saves it.
  openLine("spare");
  await userEvent.keyboard("{Enter}");
  const editor = () => document.querySelector<HTMLElement>('[data-use-when="Spare"]');
  await expect.poll(editor).not.toBeNull();
  await userEvent.click(page.getByRole("radio", { name: m.settingsUseWhenEditSay() }));
  await expect.poll(() => editor()?.querySelector("[data-use-when-condition]")).toBeNull();
  await userEvent.click(page.getByRole("button", { name: m.settingsUseWhenDone() }));
  await expect.poll(editor).toBeNull();
  expect(bridge.requests("inf:accounts:use-when")).toEqual([
    ["spare", { use: "say", when: SPARE_RULE.when }],
  ]);

  // Section: back on By the rules, a condition is removed and one added, and Done saves what is left.
  await expect.poll(() => line("spare")?.textContent).toContain(m.settingsUseWhenSay());
  openLine("spare");
  await userEvent.keyboard("{Enter}");
  await expect.poll(editor).not.toBeNull();
  await userEvent.click(page.getByRole("radio", { name: m.settingsUseWhenEditRules() }));
  const remove = editor()?.querySelector<HTMLElement>(
    '[data-use-when-condition="keep"] button',
  ) as HTMLElement;
  remove.click();
  await expect.poll(() => editor()?.querySelector('[data-use-when-condition="keep"]')).toBeNull();
  const add = editor()?.querySelector("select[aria-label]") as HTMLSelectElement;
  await userEvent.selectOptions(add, "agents");
  await expect
    .poll(() => editor()?.querySelector('[data-use-when-condition="agents"]'))
    .not.toBeNull();
  await userEvent.click(page.getByRole("button", { name: m.settingsUseWhenDone() }));
  await expect.poll(editor).toBeNull();
  expect(bridge.requests("inf:accounts:use-when").at(-1)).toEqual([
    "spare",
    {
      use: "rules",
      when: [
        { k: "hours", from: 23, to: 7, days: "every" },
        { k: "agents", max: 3 },
      ],
    },
  ]);

  // Section: Escape closes the editor with nothing sent.
  const sent = bridge.requests("inf:accounts:use-when").length;
  openLine("spare");
  await userEvent.keyboard("{Enter}");
  await expect.poll(editor).not.toBeNull();
  await userEvent.keyboard("{Escape}");
  await expect.poll(editor).toBeNull();
  expect(bridge.requests("inf:accounts:use-when")).toHaveLength(sent);
});
