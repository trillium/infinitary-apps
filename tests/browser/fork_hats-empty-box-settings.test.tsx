import { DEFAULT_HATS, type HatsSettings } from "@shared/hats";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { openWindow } from "./window";

/** How many hats the overlay draws over empty boxes, whose hats carry no word of their own. */
const emptyBoxHats = () =>
  document.querySelectorAll('[data-hats-overlay] [data-hat][data-hat-word=""]').length;

/**
 * Intent (FORK-860, approved part empty-box-hats, behind the fork's rule that a feature asked for
 * ships behind a setting on by default): Settings → Keyboard's Cursorless group reads Hats on empty
 * boxes on, Box with no hint as the name and Where a hat may write as every text box for a hats row
 * that names none; each saves to the hats row, and the switch takes the empty boxes' hats away and
 * gives them back.
 */
test("the empty-box rows read their defaults, save to the hats row, and the switch takes the hats away", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  let saved: HatsSettings = { ...DEFAULT_HATS };
  bridge.answer("inf:settings:hats:get", () => saved);
  bridge.answer("inf:settings:hats:set", (row: HatsSettings) => {
    saved = row;
    return row;
  });
  await page.viewport(1280, 900);
  await openWindow(bridge);
  // The empty main message box wears its hat before Settings opens.
  await expect.poll(emptyBoxHats).toBeGreaterThan(0);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Keyboard", exact: true }));
  const toggle = page.getByRole("switch", { name: m.settingsKeyboardCursorlessEmptyBoxes() });
  const noHint = page.getByRole("combobox", { name: m.settingsKeyboardCursorlessNoHintBox() });
  const writes = page.getByRole("combobox", { name: m.settingsKeyboardCursorlessHatWrites() });
  await expect.element(toggle).toBeChecked();
  await expect.element(noHint).toHaveValue("name");
  await expect.element(writes).toHaveValue("every-box");

  await userEvent.selectOptions(noHint, "tag");
  await expect
    .poll(() => bridge.requests("inf:settings:hats:set").at(-1))
    .toEqual([{ ...DEFAULT_HATS, noHintBox: "tag" }]);
  await userEvent.selectOptions(writes, "message-boxes");
  await expect
    .poll(() => bridge.requests("inf:settings:hats:set").at(-1))
    .toEqual([{ ...DEFAULT_HATS, noHintBox: "tag", hatWrites: "message-boxes" }]);

  await userEvent.click(toggle);
  await expect
    .poll(() => bridge.requests("inf:settings:hats:set").at(-1))
    .toEqual([
      { ...DEFAULT_HATS, noHintBox: "tag", hatWrites: "message-boxes", emptyBoxes: false },
    ]);
  await expect.element(toggle).not.toBeChecked();
  await expect.element(noHint).toBeDisabled();
  await userEvent.keyboard("{Escape}");
  await expect
    .element(page.getByRole("tab", { name: "Keyboard", exact: true }))
    .not.toBeInTheDocument();
  await expect.poll(emptyBoxHats).toBe(0);

  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Keyboard", exact: true }));
  await userEvent.click(toggle);
  await expect.element(toggle).toBeChecked();
  await userEvent.keyboard("{Escape}");
  await expect.poll(emptyBoxHats).toBeGreaterThan(0);
});
