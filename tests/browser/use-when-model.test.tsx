import type { AccountView } from "@shared/accounts";
import * as m from "@shared/i18n/messages.generated";
import type { ModelSlotsView } from "@shared/modelSlots";
import { providerLabel } from "@shared/modelSlots";
import type { ModelUseWhen } from "@shared/modelUseWhen";
import type { PiModelRefView, QuotaSnapshotView } from "@shared/quota";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Use when on a model (FORK-223's part model-rules, the captain's approved
 * plan; docs/use-when.md, "On a model"): a model's panel in Settings,
 * Intelligence, Models carries a Use when line with hours, agents at once and
 * nobody here, reached and saved from the keyboard, with the tag for what holds
 * it now and Why this model.
 */

const CODEX = "openai-codex";
const ID = "gpt-5.5";
const KEY = `${CODEX}/${ID}`;

test("a model's Use when line opens from the keyboard, offers only a model's conditions, and Done saves the rule", async () => {
  const bridge = fakeBridge(freshHome());
  const accounts: AccountView[] = [
    {
      id: "acct",
      providerId: CODEX,
      kind: "subscription_oauth",
      label: "Personal",
      enabled: true,
      connected: true,
      pinned: false,
      createdAt: 1,
    },
  ];
  const snapshot: QuotaSnapshotView = {
    generatedAt: new Date().toISOString(),
    fetchedAt: Date.now(),
    providers: [],
  };
  const pool: PiModelRefView[] = [{ provider: CODEX, id: ID }];
  let rule: ModelUseWhen | undefined = {
    when: [{ k: "hours", from: 23, to: 7, days: "every" }],
  };
  const view = (): ModelSlotsView => ({
    models: [
      {
        provider: CODEX,
        providerLabel: providerLabel(CODEX),
        id: ID,
        label: ID,
        slots: ["medium"],
        ...(rule
          ? {
              useWhen: rule,
              useWhenState: {
                ok: false,
                by: rule.when[0],
                until: Date.now() + 3_600_000,
                agents: 2,
                preferred: false,
              },
            }
          : {}),
      },
    ],
    byName: [],
    usingDefaults: false,
  });
  bridge.answer("inf:accounts:list", accounts);
  bridge.answer("inf:quota:snapshot", snapshot);
  bridge.answer("inf:quota:opened", snapshot);
  bridge.answer("inf:models:available", pool);
  bridge.answer("inf:models:slots", view);
  bridge.answer("inf:models:use-when", (_key, next) => {
    rule = next ?? undefined;
    return view();
  });
  bridge.answer("inf:settings:firstmate-model:get", null);
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));

  // Section: the model's panel opens from its pill with the keyboard and carries the line, its tag and its agents.
  const pill = await expect
    .poll(() => document.querySelector<HTMLElement>(`[data-model-row="${KEY}"] button`))
    .not.toBeNull()
    .then(() => document.querySelector<HTMLElement>(`[data-model-row="${KEY}"] button`));
  pill?.focus();
  await userEvent.keyboard("{Enter}");
  const line = () => document.querySelector<HTMLElement>(`[data-model-use-when="${ID}"]`);
  await expect.poll(line).not.toBeNull();
  expect(line()?.textContent).toContain(m.settingsUseWhenLabel());
  expect(line()?.textContent).toMatch(/11\s?PM.*7\s?AM/);
  expect(line()?.textContent).toContain("Agents working: 2");
  expect(line()?.querySelector("[data-use-when-tag]")?.textContent).toMatch(/^waits for /);

  // Section: Why this model names the rule that holds it.
  line()?.querySelector<HTMLButtonElement>("button:last-of-type")?.focus();
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => line()?.querySelector("[data-use-when-why]")?.textContent)
    .toContain("Skipped: its hours are");

  // Section: the editor offers a model's three conditions only; Add, then Done, saves the rule.
  line()?.querySelector<HTMLButtonElement>("button")?.focus();
  await userEvent.keyboard("{Enter}");
  const editor = () => document.querySelector<HTMLElement>(`[data-use-when="${ID}"]`);
  await expect.poll(editor).not.toBeNull();
  const add = editor()?.querySelector("select[aria-label]") as HTMLSelectElement;
  expect([...add.options].map((option) => option.value).filter(Boolean)).toEqual([
    "hours",
    "agents",
    "away",
  ]);
  expect(editor()?.querySelector('input[type="radio"]')?.closest("fieldset")?.hidden).toBe(true);
  await userEvent.selectOptions(add, "agents");
  await expect
    .poll(() => editor()?.querySelector('[data-use-when-condition="agents"]'))
    .not.toBeNull();
  (page.getByRole("button", { name: m.settingsUseWhenDone() }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(editor).toBeNull();
  expect(bridge.requests("inf:models:use-when")).toEqual([
    [
      KEY,
      {
        when: [
          { k: "hours", from: 23, to: 7, days: "every" },
          { k: "agents", max: 3 },
        ],
      },
    ],
  ]);
});
