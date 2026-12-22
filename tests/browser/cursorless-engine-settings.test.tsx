import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Intent: word separators and hat stability are settings, so hats can match
 * VS Code (the captain's answer on the Cursorless hats card, Dec 17). The rows
 * start at VS Code's defaults (`_`, balanced), save what is typed or picked, and
 * a separator saved there joins a hyphenated word in the message box under one hat.
 * A spoken command splits words by the saved separators too, even while hats are
 * hidden, as in VS Code (docs/hats.md, "The setting").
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

const noCommands = async () => ({ ran: false, message: "no window command in this test" });

/** Cursorless's "take token" at the cursor, a command that names no hat. */
const takeToken = {
  version: 7,
  spokenForm: "take token",
  usePrePhraseSnapshot: false,
  action: {
    name: "setSelection",
    target: {
      type: "primitive",
      modifiers: [{ type: "containingScope", scopeType: { type: "token" } }],
    },
  },
};

test("the separators and stability rows save VS Code's settings, a saved - joins a hyphenated word under one hat, and a command spoken while hats are hidden splits words as saved", async () => {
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

  // With hats hidden, taking - out of the separators reaches the words a spoken command reads.
  await runCommandServerRequest("cursorless.toggleDecorations", [false], noCommands);
  await expect.poll(() => hatWordsOver(messageBox())).toEqual([]);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: m.panelSettingsKeyboard(), exact: true }));
  await userEvent.fill(separators, "_");
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => bridge.requests("inf:settings:cursorless-engine:set").at(-1))
    .toEqual([{ wordSeparators: ["_"], hatStability: "greedy" }]);
  await userEvent.keyboard("{Escape}");
  await expect.poll(messageBox).not.toBeNull();
  const box = messageBox() as HTMLTextAreaElement;
  box.focus();
  box.setSelectionRange(2, 2);
  const taken = await runCommandServerRequest("cursorless.command", [takeToken], noCommands);
  expect(taken.ran).toBe(true);
  expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("alpha");
});
