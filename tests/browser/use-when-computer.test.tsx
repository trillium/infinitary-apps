import type { AccountView } from "@shared/accounts";
import type { AccountUseWhen, UseWhenStates } from "@shared/accountUseWhen";
import type { ThisMac } from "@shared/devices";
import * as m from "@shared/i18n/messages.generated";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { DeviceSignIns } from "@shared/signIns";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { shown } from "./devicesTab";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * FORK-223's part rules-settings, "on this Mac and on each computer that runs
 * work" (docs/use-when.md, "In Settings"): a work computer's account row draws
 * its own Use when line, its tag and its agents count from the state keyed
 * <id>@<device>, and Done saves the rule with that computer's id.
 */

const VIEW: ThisMac = {
  role: "view",
  name: "Mac mini",
  address: "192.168.1.20",
  joinedAt: Date.now() - 3_600_000,
  contact: "in-reach",
  readOnly: null,
  heardAt: Date.now(),
  caughtUp: 0,
};

const claude = (id: string): AccountView => ({
  id,
  providerId: CLAUDE_PROVIDER_ID,
  kind: "subscription_oauth",
  label: "Claude",
  enabled: true,
  connected: true,
  pinned: false,
  createdAt: Date.now() - 86_400_000,
});

const OWN = claude("acct_home");
const THERE = claude("acct_imac");
const KEY = "acct_imac@imac";
const IMAC: DeviceSignIns = {
  deviceId: "imac",
  name: "iMac",
  onThisMac: false,
  reach: "in-reach",
  customApi: true,
  flows: [],
  signIns: { providers: [], accounts: [THERE], quota: null },
};

const rowPart = (id: string, part: string) =>
  document.querySelector<HTMLElement>(`[data-account-row="${id}"] ${part}`);

test("a work computer's row shows its Use when line, tag and agents, and Done saves with that computer's id", async () => {
  const rules: Record<string, AccountUseWhen> = {
    [KEY]: { use: "rules", when: [{ k: "agents", max: 2 }] },
  };
  const state: UseWhenStates = {
    acct_home: { ok: true, agents: 0, preferred: false },
    [KEY]: { ok: false, by: { k: "agents", max: 2 }, agents: 2, preferred: false },
  };
  const bridge = fakeBridge(freshHome());
  bridge.answer("inf:devices:this-mac", VIEW);
  bridge.answer("inf:accounts:list", [OWN]);
  bridge.answer("inf:devices:shown", { shown: true });
  bridge.answer("inf:devices:sign-ins", [IMAC]);
  bridge.answer("inf:quota:opened", null);
  bridge.answer("inf:accounts:use-when:read", () => ({ rules, preferEnds: {}, state }));
  bridge.answer("inf:accounts:use-when", () => ({ ok: true, label: "Claude" }));
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));
  await userEvent.click(await shown(`[data-computer-tab="imac"]`));
  await shown(`[data-device-sign-ins="imac"] [data-account-row="${THERE.id}"]`);

  const there = () => `[data-device-sign-ins="imac"] [data-account-row="${THERE.id}"]`;
  await expect
    .poll(() => document.querySelector(`${there()} [data-use-when-tag]`)?.textContent)
    .toBe("full\u20032 of 2");
  const line = document.querySelector<HTMLElement>(
    `[data-device-sign-ins="imac"] [data-use-when-line="${THERE.id}"]`,
  );
  expect(line?.textContent).toContain("Agents working: 2");
  expect(rowPart(OWN.id, "[data-use-when-tag]")).toBeNull();

  const opener = line?.querySelector("button") as HTMLButtonElement;
  opener.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => document.querySelector("[data-use-when]")).not.toBeNull();
  const done = page.getByRole("button", { name: m.settingsUseWhenDone() }).element();
  (done as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => bridge.requests("inf:accounts:use-when").length).toBe(1);
  expect(bridge.requests("inf:accounts:use-when")[0]).toEqual([
    THERE.id,
    { use: "rules", when: [{ k: "agents", max: 2 }] },
    "imac",
  ]);
});
