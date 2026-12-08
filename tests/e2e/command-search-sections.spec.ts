import { expect, test } from "@playwright/test";
import { launchApp } from "./launch";
import { commandSearch, pressWindowKey } from "./windowKeys";

/**
 * Promised result: typing intelligence in command search opens Intelligence.
 * Data: a fresh window with the built-in Settings sections, no saved projects.
 * Completion: search closes and the Intelligence section panel holds focus.
 * The window key path opens search and confirms the choice, the same route
 * the command-search key journey uses. No shared account or sign-in.
 */
test("typing intelligence in command search opens the Intelligence section", async () => {
  const launched = await launchApp({ withMockProvider: true });
  try {
    const { app, page } = launched;
    await pressWindowKey(app, "k", ["meta"]);
    const search = commandSearch(page);
    await expect(search.field).toBeFocused();
    await search.field.fill("intelligence");
    const row = search.dialog.locator('[role="option"][data-command-section="subscriptions"]');
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute("aria-selected", "true");
    await expect(row).toContainText("Settings: Intelligence");
    await expect(
      search.dialog.locator('[role="presentation"]', { hasText: /^Settings$/ }),
    ).toHaveCount(0);
    await pressWindowKey(app, "Enter");
    await expect(search.dialog).toBeHidden();
    await expect(
      page.locator('[role="tabpanel"][data-settings-section="subscriptions"]'),
    ).toBeFocused();
  } finally {
    await launched.close();
  }
});

test("typing letters in order opens the Intelligence section", async () => {
  const launched = await launchApp({ withMockProvider: true });
  try {
    const { app, page } = launched;
    await pressWindowKey(app, "k", ["meta"]);
    const search = commandSearch(page);
    await expect(search.field).toBeFocused();
    await search.field.fill("s t s i g e");
    const row = search.dialog.locator('[role="option"][data-command-section="subscriptions"]');
    await expect(row).toBeVisible();
    await expect(row).toContainText("Settings: Intelligence");
    await row.hover();
    await expect(row).toHaveAttribute("aria-selected", "true");
    await pressWindowKey(app, "Enter");
    await expect(search.dialog).toBeHidden();
    await expect(
      page.locator('[role="tabpanel"][data-settings-section="subscriptions"]'),
    ).toBeFocused();
  } finally {
    await launched.close();
  }
});
