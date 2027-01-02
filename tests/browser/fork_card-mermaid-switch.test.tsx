import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Intent: the captain's ask of January 2027 that cards draw Mermaid graphs, built behind a setting
 * that is on by default. Its row in Settings, General reads on, and a press turns it off.
 */
test("Settings, General turns Mermaid graphs in cards off and on, from on", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  let on = true;
  bridge.answer("inf:settings:card-mermaid:get", () => on);
  bridge.answer("inf:settings:card-mermaid:set", (enabled) => {
    on = enabled;
    return on;
  });
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: m.panelSettingsGeneral(), exact: true }));
  const row = page.getByRole("switch", { name: m.settingsCardMermaidTitle(), exact: true });
  await expect.element(row).toBeChecked();
  await userEvent.click(row);
  await expect.element(row).not.toBeChecked();
  await userEvent.click(row);
  await expect.element(row).toBeChecked();
  expect(bridge.requests("inf:settings:card-mermaid:set")).toEqual([[false], [true]]);
});
