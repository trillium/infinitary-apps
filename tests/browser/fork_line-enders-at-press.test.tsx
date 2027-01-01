import * as m from "@shared/i18n/messages.generated";
import { DEFAULT_LINE_ENDERS, type LineEnderSettings } from "@shared/lineEnders";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { lineEndersView } from "../../src/renderer/src/app/lineEndersState";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

test("turning line enders off shows at once, and the window keeps the saved row until the home answers", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  let answer: (next: LineEnderSettings) => void = () => {};
  bridge.answer(
    "inf:settings:line-enders:set",
    () =>
      new Promise<LineEnderSettings>((resolve) => {
        answer = resolve;
      }),
  );
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Keyboard", exact: true }));
  const toggle = page.getByRole("switch", { name: m.settingsKeyboardLineEnders() });
  await expect.element(toggle).toBeChecked();

  await userEvent.click(toggle);
  await expect.element(toggle).not.toBeChecked();
  expect(lineEndersView().settings.enabled).toBe(true);

  answer({ ...DEFAULT_LINE_ENDERS, enabled: false });
  await expect.poll(() => lineEndersView().settings.enabled).toBe(false);
  await expect.element(toggle).not.toBeChecked();
});
