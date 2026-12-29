import { DEFAULT_HATS, type HatsSettings } from "@shared/hats";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openWindow } from "./window";

/**
 * Intent (FORK-909: behind a setting on by default; the captain: "I like greedy hat reallocation in
 * cursorless"): Settings → Keyboard's Cursorless group has a Hat stability row with VS Code's three
 * choices, Greedy picked for a hats row that names none, and a pick saves to the hats row.
 */
test("the Hat stability row picks Greedy by default and saves a pick to the hats row", async () => {
  const bridge = fakeBridge(freshHome());
  let saved: HatsSettings = { ...DEFAULT_HATS };
  bridge.answer("inf:settings:hats:get", () => saved);
  bridge.answer("inf:settings:hats:set", (row: HatsSettings) => {
    saved = row;
    return row;
  });
  await page.viewport(1280, 900);
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Keyboard", exact: true }));
  const choice = page.getByRole("combobox", {
    name: m.settingsKeyboardCursorlessStability(),
    exact: true,
  });
  await expect.element(choice).toHaveValue("greedy");
  await expect.element(choice).toBeEnabled();
  expect(
    [...(choice.element() as HTMLSelectElement).options].map((option) => option.textContent),
  ).toEqual([
    m.settingsKeyboardCursorlessStabilityGreedy(),
    m.settingsKeyboardCursorlessStabilityBalanced(),
    m.settingsKeyboardCursorlessStabilityStable(),
  ]);
  await userEvent.selectOptions(choice, "balanced");
  await expect
    .poll(() => bridge.requests("inf:settings:hats:set").at(-1))
    .toEqual([{ ...DEFAULT_HATS, stability: "balanced" }]);
  await expect.element(choice).toHaveValue("balanced");
  await userEvent.selectOptions(choice, "greedy");
  await expect
    .poll(() => bridge.requests("inf:settings:hats:set").at(-1))
    .toEqual([{ ...DEFAULT_HATS, stability: "greedy" }]);
});
