import { expect, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { settingRow, settingsSection } from "./settings";
import { commandSearch, pressKey, pressWindowKey } from "./windowKeys";

const PRO = "MacBook Pro";
const AIR = "MacBook Air";

/**
 * The first mate on one app and its window on a second, joined as Settings,
 * Devices joins them. `without` stands in for a first mate older than the
 * hats row (`INFINITARY_CONTRACT_CHANGES_WITHOUT`).
 */
async function joined(without?: string): Promise<{ pro: LaunchedApp; air: LaunchedApp }> {
  const pro = await launchApp({
    userDataDir: scratchDir("infinitary-hats-view-home-"),
    hats: true,
    env: {
      INFINITARY_DEVICE_NAME: PRO,
      ...(without ? { INFINITARY_CONTRACT_CHANGES_WITHOUT: without } : {}),
    },
  });
  const air = await launchApp({
    userDataDir: scratchDir("infinitary-hats-view-window-"),
    env: { INFINITARY_DEVICE_NAME: AIR },
  });
  const invite = await pro.page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));
  await air.page.evaluate((link) => {
    void window.infinitary.devices.join(link);
  }, invite.link);
  // Joining starts the window over, which takes longer than one look.
  await expect(air.page.locator("[data-remote-control]")).toHaveAttribute(
    "data-remote-control",
    "in-reach",
    { timeout: 30_000 },
  );
  await pressKey(air.page.getByRole("button", { name: "Settings", exact: true }), "Enter");
  await pressKey(
    air.page.getByRole("tablist").first().getByRole("tab", { name: "Keyboard", exact: true }),
    "Enter",
  );
  await expect(settingsSection(air.page, "keyboard")).toBeVisible();
  return { pro, air };
}

// FORK-754's scenario hats-row-in-another-computers-window: the window reads and saves
// its first mate's hats row, and says to update Infinitary there when the first mate
// lists no hats-settings change.
test("a window on another computer reads and saves its first mate's Cursorless row", async () => {
  test.setTimeout(180_000);
  const { pro, air } = await joined();
  try {
    const row = settingRow(air.page, "cursorless");
    await expect(row.getByRole("switch")).toBeChecked();
    await expect(row.getByText(m.viewHatsUpdateThere({ mac: PRO }))).toHaveCount(0);
    // Checked before the switch is turned off, since turning Cursorless off disables the separators row.
    // Each row is enabled once its read has answered, so the refusal text is checked after that.
    const cheatsheet = settingRow(air.page, "cursorless-cheatsheet");
    await expect(cheatsheet.getByRole("switch")).toBeEnabled();
    await expect(cheatsheet.getByText(m.viewCheatsheetUpdateThere({ mac: PRO }))).toHaveCount(0);
    const separators = settingRow(air.page, "cursorless-separators");
    await expect(separators.locator("input")).toBeEnabled();
    await expect(separators.getByText(m.viewCursorlessEngineUpdateThere({ mac: PRO }))).toHaveCount(
      0,
    );
    const typeAtCursor = settingRow(air.page, "cursorless-type-at-cursor");
    await expect(typeAtCursor.getByRole("switch")).toBeVisible();
    await row.getByRole("switch").click();
    await expect(row.getByRole("switch")).not.toBeChecked();
    await expect
      .poll(() =>
        pro.page.evaluate(() => window.infinitary.settings.getHats().then((r) => r.enabled)),
      )
      .toBe(false);
  } finally {
    await air.close();
    await pro.close();
  }
});

test("a window whose first mate lacks hats-settings says to update it there", async () => {
  test.setTimeout(180_000);
  const { pro, air } = await joined("hats-settings");
  try {
    const row = settingRow(air.page, "cursorless");
    await expect(row.getByText(m.viewHatsUpdateThere({ mac: PRO }))).toBeVisible();
    await expect(row.getByRole("switch")).not.toBeChecked();
    await expect(air.page.locator("[data-hats-overlay] [data-hat]")).toHaveCount(0);
    // Take a word by its hat is refused in the same words and starts no hat mode.
    const search = commandSearch(air.page);
    await pressWindowKey(air.app, "k", ["meta"]);
    await search.field.fill("take a word by its hat");
    await expect(search.row("hats.take")).toHaveAttribute("aria-selected", "true");
    await expect(search.row("hats.take").locator("[data-command-refusal]")).toHaveText(
      m.viewHatsUpdateThere({ mac: PRO }),
    );
    await pressWindowKey(air.app, "Enter");
    await expect(search.dialog).toBeVisible();
    await expect(air.page.locator("[data-hats-status]")).toHaveCount(0);
    await pressWindowKey(air.app, "Escape");
    await expect(search.dialog).toHaveCount(0);
  } finally {
    await air.close();
    await pro.close();
  }
});

// The other Cursorless rows that `hatsGate.ts` refuses to a first mate without their change: the Cheatsheet and
// word separators rows say to update Infinitary there, and the type-at-cursor switch is not drawn.
test("a window whose first mate lacks cursorless-cheatsheet-switch says to update it there", async () => {
  test.setTimeout(180_000);
  const { pro, air } = await joined("cursorless-cheatsheet-switch");
  try {
    const row = settingRow(air.page, "cursorless-cheatsheet");
    await expect(row.getByText(m.viewCheatsheetUpdateThere({ mac: PRO }))).toBeVisible();
  } finally {
    await air.close();
    await pro.close();
  }
});

test("a window whose first mate lacks cursorless-engine-settings says to update it there", async () => {
  test.setTimeout(180_000);
  const { pro, air } = await joined("cursorless-engine-settings");
  try {
    const row = settingRow(air.page, "cursorless-separators");
    await expect(row.getByText(m.viewCursorlessEngineUpdateThere({ mac: PRO }))).toBeVisible();
  } finally {
    await air.close();
    await pro.close();
  }
});

test("a window whose first mate lacks hats-type-at-cursor draws no type-at-cursor switch", async () => {
  test.setTimeout(180_000);
  const { pro, air } = await joined("hats-type-at-cursor");
  try {
    // The switch's absence means nothing before the read has answered, so the window's own read must reject.
    await expect(
      air.page.evaluate(() => window.infinitary.settings.getTypeAtCursor()),
    ).rejects.toThrow(m.viewHatsUpdateThere({ mac: PRO }));
    await expect(air.page.locator('[data-setting="cursorless-type-at-cursor"]')).toHaveCount(0);
  } finally {
    await air.close();
    await pro.close();
  }
});

test("a window whose first mate lacks hat stability says to update it there when stability is picked", async () => {
  test.setTimeout(180_000);
  const { pro, air } = await joined("hats-stability");
  try {
    await settingRow(air.page, "cursorless-stability").locator("select").selectOption("balanced");
    await expect(
      settingRow(air.page, "cursorless").getByText(m.viewHatsUpdateThere({ mac: PRO })),
    ).toBeVisible();
  } finally {
    await air.close();
    await pro.close();
  }
});
