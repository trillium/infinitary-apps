import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Intent: word separators and hat stability are settings, so hats can match
 * VS Code (the captain's answer on the Cursorless hats card, Dec 17). The rows
 * start at VS Code's defaults (`_`, balanced), save what is typed or picked, and
 * a separator saved there joins a hyphenated word in the message box under one hat.
 */

/** The words of the hats drawn over `region`, sorted. */
function hatWordsOver(region: Element | null): string[] {
  if (!region) return [];
  return [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")]
    .filter((hat) => {
      const at = hat.getBoundingClientRect();
      const under = document.elementFromPoint(at.left + at.width / 2, at.bottom + 4);
      return under !== null && region.contains(under);
    })
    .map((hat) => hat.dataset.hatWord ?? "")
    .sort();
}

const messageBox = () => document.querySelector<HTMLTextAreaElement>('[name="task-prompt"]');

test("the separators and stability rows save VS Code's settings, and a saved - joins a hyphenated word under one hat", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  bridge.answer("inf:settings:cursorless-engine:set", (row) => row);
  await openSize();
  await openWindow(bridge);
  await expect.poll(messageBox).not.toBeNull();
  await userEvent.fill(
    page.elementLocator(messageBox() as HTMLTextAreaElement),
    "alpha-beta gamma_delta",
  );
  // VS Code's default separator is _ alone: the hyphen splits its word and wears a hat of its own.
  await expect
    .poll(() => hatWordsOver(messageBox()))
    .toEqual(["-", "alpha", "beta", "gamma_delta"]);

  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: m.panelSettingsKeyboard(), exact: true }));
  const separators = page.getByRole("textbox", {
    name: m.settingsKeyboardCursorlessSeparators(),
    exact: true,
  });
  const stability = page.getByRole("combobox", {
    name: m.settingsKeyboardCursorlessStability(),
    exact: true,
  });
  await expect.element(separators).toHaveValue("_");
  await expect.element(stability).toHaveValue("balanced");
  await expect
    .element(
      page.getByText(m.settingsKeyboardCursorlessStabilityBalancedMeaning(), { exact: true }),
    )
    .toBeVisible();

  await userEvent.fill(separators, "_-");
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => bridge.requests("inf:settings:cursorless-engine:set"))
    .toEqual([[{ wordSeparators: ["_", "-"], hatStability: "balanced" }]]);
  await expect.element(separators).toHaveValue("_ -");

  await userEvent.selectOptions(stability, "greedy");
  await expect
    .poll(() => bridge.requests("inf:settings:cursorless-engine:set").at(-1))
    .toEqual([{ wordSeparators: ["_", "-"], hatStability: "greedy" }]);
  await expect
    .element(page.getByText(m.settingsKeyboardCursorlessStabilityGreedyMeaning(), { exact: true }))
    .toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
  await expect.poll(() => hatWordsOver(messageBox())).toEqual(["alpha-beta", "gamma_delta"]);
});
