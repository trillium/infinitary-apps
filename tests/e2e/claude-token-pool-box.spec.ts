import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { regionShot } from "./pictures";
import { launchSecrets } from "./secretsHarness";
import { setThemeViaSettings } from "./theme";
import { focusOn, pressKey, typeInto } from "./windowKeys";

/**
 * SCR-120's approved plan, part pool-settings-ui: the person adds Claude setup
 * tokens in Settings → Intelligence → Subscriptions, puts them in the order a
 * turn tries them and reads which one the next turn runs on. A pasted token
 * appears only as a fingerprint and the saved file never holds its value.
 * The box opens from the Claude row's ⋯ menu, and the journey adds, moves and
 * pauses by keys alone, apart from two pointer drags (docs/keyboard.md, "A new feature").
 */

const WORK = "sk-ant-oat01-e2e-box-work-not-a-real-token-1111111111";
const HOME = "sk-ant-oat01-e2e-box-home-not-a-real-token-2222222222";
const SPARE = "sk-ant-oat01-e2e-box-spare-not-a-real-token-3333333333";
const WORK_NEW = "sk-ant-oat01-e2e-box-work-new-not-a-real-token-4444444444";

/** Adds one pasted token with the keyboard, as a person does. */
async function addToken(page: Page, name: string, token: string): Promise<void> {
  const box = page.locator("[data-claude-token-pool]");
  await pressKey(box.locator("[data-pool-add]"), "Enter");
  const form = box.locator("[data-pool-add-form]");
  const nameField = form.getByLabel(m.settingsClaudePoolAddNameLabel());
  await focusOn(nameField);
  await typeInto(nameField, name);
  const tokenField = form.getByLabel(m.settingsClaudePoolAddTokenLabel(), { exact: true });
  await focusOn(tokenField);
  await typeInto(tokenField, token);
  await pressKey(
    form.getByRole("button", { name: m.settingsClaudePoolAddSubmit(), exact: true }),
    "Enter",
  );
  await expect(box.locator(`[data-pool-row="${name}"]`)).toBeVisible();
}

/** How many pixels differ between two PNGs of one region, decoded in the app's own Chromium. */
function changedPixels(page: Page, before: Buffer, after: Buffer): Promise<number> {
  return page.evaluate(
    async ([a, b]) => {
      const read = async (base64: string) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, bitmap.width, bitmap.height);
      };
      const [x, y] = await Promise.all([read(a as string), read(b as string)]);
      if (x.width !== y.width || x.height !== y.height) return Number.POSITIVE_INFINITY;
      let changed = 0;
      for (let at = 0; at < x.data.length; at += 4)
        if (
          x.data[at] !== y.data[at] ||
          x.data[at + 1] !== y.data[at + 1] ||
          x.data[at + 2] !== y.data[at + 2]
        )
          changed += 1;
      return changed;
    },
    [before.toString("base64"), after.toString("base64")],
  );
}

test("a person adds tokens, moves one up and pauses it, and sees which token runs next", async () => {
  const userDataDir = scratchDir("infinitary-e2e-");
  seedAccountStore(userDataDir, "anthropic-claude", "acct_claude_pool");
  seedAccountRegistry(userDataDir, [
    {
      id: "acct_claude_pool",
      providerId: "anthropic-claude",
      kind: "subscription_oauth",
      label: "Personal",
      enabled: true,
      createdAt: Date.parse("2026-08-02T00:00:00Z"),
    },
  ]);
  const app = await launchSecrets({ userDataDir });
  try {
    const { page } = app;
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Intelligence" }).click();
    const box = page.locator("[data-claude-token-pool]");
    const row = page.locator('[data-account-row="acct_claude_pool"]');
    await expect(row).toBeVisible();
    // The box is folded; the Claude row says what the pool holds.
    await expect(box).toHaveCount(0);
    await expect(row).toContainText(
      `${m.settingsClaudePoolRowName()} · ${m.settingsClaudePoolSummaryNone()}`,
    );

    // The row's ⋯ menu opens the box.
    const openBox = async () => {
      const menu = row.getByRole("button", {
        name: m.settingsSubscriptionsRowActions({ account: "Personal" }),
      });
      await pressKey(menu, "Enter");
      await pressKey(page.getByRole("menuitem", { name: m.settingsClaudePoolMenu() }), "Enter");
      await expect(box).toBeVisible();
    };
    await openBox();
    // The box opens directly under the row and takes focus.
    await expect(box).toBeFocused();
    // The focus ring is drawn over the box's own opaque panels, so a strip down the box's left
    // edge changes when the box loses focus; a ring painted under the panels changes only the
    // gap between them.
    const edge = await box.evaluate((node) => {
      const outer = node.getBoundingClientRect();
      return { x: outer.x, y: outer.y + 16, width: 12, height: outer.height - 32 };
    });
    const ringed = await page.screenshot({ clip: edge });
    await box.evaluate((node) => (node as HTMLElement).blur());
    const plain = await page.screenshot({ clip: edge });
    expect(await changedPixels(page, ringed, plain)).toBeGreaterThan(edge.height * 3);
    expect(
      await row.evaluate((node, selector) => {
        const next = node.nextElementSibling;
        return next?.matches(selector) ?? false;
      }, "[data-claude-token-pool]"),
    ).toBe(true);
    await expect(box.locator("[data-pool-summary]")).toHaveText(m.settingsClaudePoolSummaryNone());

    for (const [name, token] of [
      ["Work", WORK],
      ["Home", HOME],
    ] as const) {
      await addToken(page, name, token);
    }

    const names = box.locator("[data-pool-row]");
    await expect(names).toHaveCount(2);
    await expect(box.locator('[data-pool-row="Work"]')).toContainText(
      m.settingsClaudePoolTokenNext(),
    );
    await expect(box.locator("[data-pool-summary]")).toContainText("Work");
    // Only a fingerprint is on screen, never a value.
    await expect(box).not.toContainText("sk-ant-");
    await expect(box.locator("[data-pool-print]").first()).toHaveText(/[0-9a-f]{8}/);

    await regionShot(box, test.info().outputPath("pool-two-tokens.png"));

    // The arrow moves Home above Work, and the next token follows the order.
    await pressKey(box.locator('[data-pool-row="Home"] [data-pool-up]'), "Enter");
    await expect(names.first()).toHaveAttribute("data-pool-row", "Home");
    await expect(box.locator("[data-pool-next]")).toContainText("Home");
    // At the top its up arrow is off, so focus stays on the row at its other arrow.
    await expect(box.locator('[data-pool-row="Home"] [data-pool-down]')).toBeFocused();

    // Pausing Home hands the turn back to Work, and the box names the paused token.
    await pressKey(
      box.getByRole("switch", { name: m.settingsClaudePoolTokenPauseLabel({ name: "Home" }) }),
      "Space",
    );
    await expect(box.locator("[data-pool-next]")).toContainText("Work");
    await expect(box.locator("[data-pool-why]")).toHaveText(
      m.settingsClaudePoolNextFirstPaused({ name: "Home" }),
    );

    await regionShot(box, test.info().outputPath("pool-home-paused.png"));

    await setThemeViaSettings(page, "light", { close: false });
    await page.getByRole("tab", { name: "Intelligence" }).click();
    await openBox();
    // The box is taller than the window now, and opening it keeps the Claude row in view.
    await expect(row).toBeInViewport({ ratio: 1 });
    await regionShot(box, test.info().outputPath("pool-home-paused-light.png"));

    // A third token lets a move land mid-list, and a rename and a remove each drop the row that
    // had focus: focus must follow the person's keys through all three.
    await addToken(page, "Spare", SPARE);
    await pressKey(box.locator('[data-pool-row="Home"] [data-pool-down]'), "Enter");
    await expect(names.nth(1)).toHaveAttribute("data-pool-row", "Home");
    await expect(box.locator('[data-pool-row="Home"] [data-pool-down]')).toBeFocused();
    const menuOf = (name: string) =>
      box.locator(`[data-pool-row="${name}"]`).getByRole("button", {
        name: m.settingsClaudePoolTokenMenu({ name }),
      });
    await pressKey(menuOf("Spare"), "Enter");
    await pressKey(
      page.getByRole("menuitem", { name: m.settingsClaudePoolTokenRename() }),
      "Enter",
    );
    const renameField = box.getByLabel(m.settingsClaudePoolRenameLabel({ name: "Spare" }));
    await focusOn(renameField);
    await renameField.fill("Cold");
    await pressKey(
      box.getByRole("button", { name: m.settingsClaudePoolRenameSave(), exact: true }),
      "Enter",
    );
    await expect(box.locator('[data-pool-row="Cold"]')).toBeVisible();
    await expect(menuOf("Cold")).toBeFocused();
    await pressKey(menuOf("Cold"), "Enter");
    await pressKey(
      page.getByRole("menuitem", { name: m.settingsClaudePoolTokenRemove() }),
      "Enter",
    );
    await pressKey(box.locator("[data-pool-remove-confirm]"), "Enter");
    await expect(box.locator('[data-pool-row="Cold"]')).toHaveCount(0);
    await expect(menuOf("Home")).toBeFocused();

    // A token the person keeps in a file of their own is named by its path, and a relative path is
    // refused; the saved file holds the path and no value.
    await pressKey(box.locator("[data-pool-add]"), "Enter");
    const adding = box.locator("[data-pool-add-form]");
    const diskName = adding.getByLabel(m.settingsClaudePoolAddNameLabel());
    await focusOn(diskName);
    await typeInto(diskName, "Disk");
    await pressKey(
      adding.getByRole("button", { name: m.settingsClaudePoolAddFileLink() }),
      "Enter",
    );
    const diskFile = adding.getByLabel(m.settingsClaudePoolAddFileLabel());
    await focusOn(diskFile);
    await typeInto(diskFile, "tokens/disk.token");
    await pressKey(
      adding.getByRole("button", { name: m.settingsClaudePoolAddSubmit(), exact: true }),
      "Enter",
    );
    await expect(adding.locator("[data-pool-add-error]")).toBeVisible();
    await expect(box.locator('[data-pool-row="Disk"]')).toHaveCount(0);
    const diskPath = join(userDataDir, "disk.token");
    await diskFile.fill(diskPath);
    await pressKey(
      adding.getByRole("button", { name: m.settingsClaudePoolAddSubmit(), exact: true }),
      "Enter",
    );
    await expect(box.locator('[data-pool-row="Disk"] [data-pool-print]')).toHaveText(
      m.settingsClaudePoolTokenFile({ file: diskPath }),
    );
    const withDisk = JSON.parse(
      readFileSync(join(userDataDir, "claude-token-pool.json"), "utf8"),
    ) as {
      tokens: { account: string; file?: string; ref?: string }[];
    };
    expect(withDisk.tokens.find((token) => token.account === "Disk")).toEqual({
      account: "Disk",
      file: diskPath,
    });
    await pressKey(menuOf("Disk"), "Enter");
    await pressKey(
      page.getByRole("menuitem", { name: m.settingsClaudePoolTokenRemove() }),
      "Enter",
    );
    await pressKey(box.locator("[data-pool-remove-confirm]"), "Enter");
    await expect(box.locator('[data-pool-row="Disk"]')).toHaveCount(0);

    // A drag moves a token and the box says where it went; the second drag puts it back.
    const live = box.getByRole("status");
    await box
      .locator('[data-pool-row="Home"]')
      .dragTo(box.locator('[data-pool-row="Work"]'), { targetPosition: { x: 40, y: 2 } });
    await expect(names.first()).toHaveAttribute("data-pool-row", "Home");
    await expect(live).toHaveText(m.settingsClaudePoolMoved({ name: "Home", place: "1" }));
    await box
      .locator('[data-pool-row="Work"]')
      .dragTo(box.locator('[data-pool-row="Home"]'), { targetPosition: { x: 40, y: 2 } });
    await expect(names.first()).toHaveAttribute("data-pool-row", "Work");
    await expect(live).toHaveText(m.settingsClaudePoolMoved({ name: "Work", place: "1" }));
    await expect(box.locator('[data-pool-row="Work"] [data-pool-up]')).toBeDisabled();
    await expect(box.locator('[data-pool-row="Home"] [data-pool-down]')).toBeDisabled();

    // Replace token keeps the token's place and changes its fingerprint, and a taken name is
    // refused by Rename.
    const printOfWork = box.locator('[data-pool-row="Work"] [data-pool-print]');
    const printBefore = await printOfWork.textContent();
    await pressKey(menuOf("Work"), "Enter");
    await pressKey(
      page.getByRole("menuitem", { name: m.settingsClaudePoolTokenReplace() }),
      "Enter",
    );
    const replaceField = box.getByLabel(m.settingsClaudePoolReplaceLabel({ name: "Work" }), {
      exact: true,
    });
    await focusOn(replaceField);
    await typeInto(replaceField, WORK_NEW);
    await pressKey(
      box.getByRole("button", { name: m.settingsClaudePoolReplaceSave(), exact: true }),
      "Enter",
    );
    await expect(printOfWork).not.toHaveText(printBefore ?? "");
    await expect(names.first()).toHaveAttribute("data-pool-row", "Work");
    await pressKey(menuOf("Work"), "Enter");
    await pressKey(
      page.getByRole("menuitem", { name: m.settingsClaudePoolTokenRename() }),
      "Enter",
    );
    const taken = box.getByLabel(m.settingsClaudePoolRenameLabel({ name: "Work" }));
    await focusOn(taken);
    await taken.fill("Home");
    await pressKey(
      box.getByRole("button", { name: m.settingsClaudePoolRenameSave(), exact: true }),
      "Enter",
    );
    await expect(box.locator("[data-pool-rename] [role='alert']")).toBeVisible();
    await expect(names.first()).toHaveAttribute("data-pool-row", "Work");
    await taken.fill("");
    await pressKey(
      box.getByRole("button", { name: m.settingsClaudePoolRenameSave(), exact: true }),
      "Enter",
    );
    await expect(box.locator("[data-pool-rename] [role='alert']")).toHaveText(
      m.settingsClaudePoolProblemAccount(),
    );
    await pressKey(taken, "Escape");

    // The reserve moves in steps, and an allowance address without {account} is refused.
    await pressKey(box.locator("[data-pool-reserve-more]"), "Enter");
    await expect(box.locator("[data-pool-reserve]")).toContainText(
      m.settingsClaudePoolReserveValue({ percent: "15" }),
    );
    const radios = box.locator("[data-pool-rule] input[type='radio']");
    await pressKey(radios.nth(1), "Space");
    await expect(radios.nth(1)).toBeChecked();
    const source = box.locator("[data-pool-source]");
    await source.locator("select").selectOption("file");
    const where = source.getByLabel(m.settingsClaudePoolSourceFile());
    await focusOn(where);
    await typeInto(where, join(userDataDir, "allowance.json"));
    await pressKey(source.getByRole("button", { name: m.settingsClaudePoolSourceSave() }), "Enter");
    await expect(box.locator("[data-pool-error]")).toHaveText(
      m.settingsClaudePoolProblemAllowance(),
    );
    await pressKey(radios.nth(0), "Space");
    await expect(radios.nth(0)).toBeChecked();

    // A pasted value that is not a setup token is refused and adds no row.
    await pressKey(box.locator("[data-pool-add]"), "Enter");
    const bad = box.locator("[data-pool-add-form]");
    const badName = bad.getByLabel(m.settingsClaudePoolAddNameLabel());
    await focusOn(badName);
    await typeInto(badName, "Bad");
    const badToken = bad.getByLabel(m.settingsClaudePoolAddTokenLabel(), { exact: true });
    await focusOn(badToken);
    await typeInto(badToken, "not-a-token");
    await pressKey(
      bad.getByRole("button", { name: m.settingsClaudePoolAddSubmit(), exact: true }),
      "Enter",
    );
    await expect(bad.getByText(m.settingsClaudePoolProblemToken())).toBeVisible();
    await expect(box.locator('[data-pool-row="Bad"]')).toHaveCount(0);

    // Closing the box leaves the row saying which token is next.
    await pressKey(box.locator("[data-pool-close]"), "Enter");
    await expect(box).toHaveCount(0);
    await expect(
      row.getByRole("button", {
        name: m.settingsSubscriptionsRowActions({ account: "Personal" }),
      }),
    ).toBeFocused();
    await expect(row).toContainText(
      `${m.settingsClaudePoolRowName()} · ${m.settingsClaudePoolSummaryNext({ count: 2, name: "Work" })}`,
    );

    const saved = readFileSync(join(userDataDir, "claude-token-pool.json"), "utf8");
    expect(saved).not.toContain(WORK);
    expect(saved).not.toContain(HOME);
    expect(saved).not.toContain(WORK_NEW);
    const file = JSON.parse(saved) as { tokens: { account: string; paused?: boolean }[] };
    expect(file.tokens.map((token) => token.account)).toEqual(["Work", "Home"]);
    expect(file.tokens[1]?.paused).toBe(true);
  } finally {
    await app.close();
  }
});

test("with no Claude account the box waits behind a one-line entry, and Close returns to it", async () => {
  const app = await launchSecrets({ userDataDir: scratchDir("infinitary-e2e-") });
  try {
    const { page } = app;
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Intelligence" }).click();
    const box = page.locator("[data-claude-token-pool]");
    const entry = page.locator("[data-pool-entry]");
    await expect(entry).toBeVisible();
    await expect(box).toHaveCount(0);
    await pressKey(entry.getByRole("button", { name: m.settingsClaudePoolOpen() }), "Enter");
    await expect(box).toBeVisible();
    await expect(box).toBeFocused();
    await pressKey(box.locator("[data-pool-close]"), "Enter");
    await expect(box).toHaveCount(0);
    await expect(entry.getByRole("button", { name: m.settingsClaudePoolOpen() })).toBeFocused();
  } finally {
    await app.close();
  }
});
