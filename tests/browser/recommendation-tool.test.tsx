import type { AccountView } from "@shared/accounts";
import type { AccountUseWhen, UseWhenStates } from "@shared/accountUseWhen";
import * as m from "@shared/i18n/messages.generated";
import type { RecommendationToolSetting } from "@shared/recommendationTool";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { shown } from "./devicesTab";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * The Recommendation tool setting and the Only when my tool recommends it
 * condition (FORK-223's part ask-my-tool; docs/use-when.md, "Asking my
 * tool"): each control is focused and pressed from the keyboard; only a
 * native select's choice is set through the select.
 */

const WORK: AccountView = {
  id: "work",
  providerId: "openai-codex",
  kind: "subscription_oauth",
  label: "Work",
  enabled: true,
  connected: true,
  pinned: false,
  createdAt: Date.now() - 86_400_000,
};

const TOOL_RULE: AccountUseWhen = { use: "rules", when: [{ k: "tool" }] };

const row = () => document.querySelector<HTMLElement>("[data-recommendation-tool]");
const field = (name: string) => page.getByRole("textbox", { name, exact: true }).element();

async function press(control: Element | null | undefined, key = "{Enter}") {
  expect(control).toBeTruthy();
  (control as HTMLElement).focus();
  await userEvent.keyboard(key);
}

test("sets the Recommendation tool from the keyboard, and an account row says when the tool is silent", async () => {
  let saved: RecommendationToolSetting = { kind: "none" };
  const rules: Record<string, AccountUseWhen> = { work: TOOL_RULE };
  const state: UseWhenStates = {
    work: { ok: false, by: { k: "tool" }, tool: "silent", agents: 0, preferred: false },
  };
  const bridge = fakeBridge(freshHome());
  bridge.answer("inf:accounts:list", () => [WORK]);
  bridge.answer("inf:accounts:custom:list", []);
  bridge.answer("inf:quota:snapshot", {
    generatedAt: new Date().toISOString(),
    fetchedAt: Date.now(),
    providers: [],
  });
  bridge.answer("inf:quota:opened", null);
  bridge.answer("inf:accounts:use-when:read", () => ({
    rules,
    preferEnds: {},
    state,
    recommendationTool: saved,
  }));
  bridge.answer("inf:accounts:recommendation-tool", (setting) => {
    saved = setting;
    return { ok: true };
  });
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));
  await shown("[data-recommendation-tool]");

  // Section: the row's tag and its Use when line say the tool is silent.
  const tag = document.querySelector<HTMLElement>('[data-account-row="work"] [data-use-when-tag]');
  expect(tag?.textContent).toBe(m.settingsUseWhenTagToolSilent());
  expect(document.querySelector('[data-use-when-line="work"]')?.textContent).toContain(
    m.settingsUseWhenSumTool(),
  );

  // Section: a command needs a whole path; a relative one says so, and Save saves the whole one.
  await userEvent.selectOptions(
    page.getByRole("combobox", { name: m.settingsRecToolKindLabel() }).element(),
    "command",
  );
  await press(field(m.settingsRecToolPathLabel()));
  await userEvent.keyboard("pick-tool");
  await expect
    .poll(() =>
      row()
        ?.querySelector("[data-recommendation-problem]")
        ?.getAttribute("data-recommendation-problem"),
    )
    .toBe("bad-path");
  await userEvent.clear(field(m.settingsRecToolPathLabel()));
  await userEvent.keyboard("/usr/local/bin/pick-tool");
  await expect.poll(() => row()?.querySelector("[data-recommendation-problem]")).toBeNull();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => bridge.requests("inf:accounts:recommendation-tool").length).toBe(1);
  expect(bridge.requests("inf:accounts:recommendation-tool")[0]).toEqual([
    { kind: "command", path: "/usr/local/bin/pick-tool" },
  ]);

  // Section: a plain http address says it is not used until its switch is on.
  await userEvent.selectOptions(
    page.getByRole("combobox", { name: m.settingsRecToolKindLabel() }).element(),
    "http",
  );
  await press(field(m.settingsRecToolAddressLabel()));
  await userEvent.keyboard("http://127.0.0.1:9/pick");
  await expect
    .poll(() =>
      row()
        ?.querySelector("[data-recommendation-problem]")
        ?.getAttribute("data-recommendation-problem"),
    )
    .toBe("plain-http");
  await press(
    page.getByRole("switch", { name: m.settingsRecToolPlainHttp() }).element(),
    "{Space}",
  );
  await expect.poll(() => row()?.querySelector("[data-recommendation-problem]")).toBeNull();
  await press(page.getByRole("button", { name: m.settingsRecToolSave() }).element());
  await expect.poll(() => bridge.requests("inf:accounts:recommendation-tool").length).toBe(2);
  expect(bridge.requests("inf:accounts:recommendation-tool")[1]).toEqual([
    { kind: "http", url: "http://127.0.0.1:9/pick", allowPlainHttp: true },
  ]);
});
