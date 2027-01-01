import * as m from "@shared/i18n/messages.generated";
import { DEFAULT_LINE_ENDERS, type LineEnderSettings } from "@shared/lineEnders";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { lineEndersView } from "../../src/renderer/src/app/lineEndersState";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Settings, Keyboard, Line enders (docs/composer.md, "Line enders"). The
 * captain: "Leave it as a configurable setting with the ones that I added as
 * my defaults".
 */

test("the line enders row shows the default words, saves a changed list and turns off", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  bridge.answer("inf:settings:line-enders:set", (next: LineEnderSettings) => next);
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Keyboard", exact: true }));
  const words = page.getByRole("textbox", { name: m.settingsKeyboardLineEnderWords() });
  await expect.element(words).toHaveValue(DEFAULT_LINE_ENDERS.words.join(", "));
  const saved = () => bridge.requests("inf:settings:line-enders:set").map(([next]) => next);

  await userEvent.fill(words, "Bravely, over and out");
  await userEvent.keyboard("{Enter}");
  await expect.poll(saved).toEqual([{ enabled: true, words: ["bravely", "over", "and", "out"] }]);
  await expect.element(words).toHaveValue("bravely, over, and, out");

  await userEvent.click(page.getByRole("switch", { name: m.settingsKeyboardLineEnders() }));
  await expect.poll(() => saved().length).toBe(2);
  expect(saved()[1]).toEqual({ enabled: false, words: ["bravely", "over", "and", "out"] });
  await expect.element(words).toBeDisabled();
});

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
