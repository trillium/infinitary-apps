import { expect, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { OPENCODE_FREE_PROVIDER_ID } from "../../src/shared/opencode";
import { openCodeStandInInHome } from "../helpers/opencodeInHome";
import { chooseWhereFirstMateLives } from "./firstLaunch";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { heroShot } from "./pictures";

/**
 * Intent: the approved OpenCode plan. The crew-only chip turns the installed
 * program on with no sign-in, and a missing program stays grey with the
 * install link. The stand-in speaks the program's protocol. No OpenCode
 * sign-in and no network call.
 */

test("a missing OpenCode program greys the chip and links the install page", async () => {
  test.setTimeout(90_000);
  const launched = await launchApp();
  try {
    const { app, page } = launched;
    await expect(page.locator("[data-first-run-gate]")).toHaveAttribute(
      "data-first-run-gate",
      "open",
    );
    await chooseWhereFirstMateLives(page, "here");
    const chip = page.locator(`[data-connect-provider="${OPENCODE_FREE_PROVIDER_ID}"]`);
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAttribute("aria-disabled", "true");
    const link = page.locator(`[data-connect-install="${OPENCODE_FREE_PROVIDER_ID}"]`);
    await expect(link).toHaveText(m.accountsOpenCodeInstallLink());
    await expect(link).toHaveAttribute("href", "https://opencode.ai/download");
    await resizeWindow(app, page, { width: 1280, height: 900 });
    await heroShot(app, page, {
      region: page.locator('[data-connect-group="crew"]').locator(".."),
      anchors: [chip, link],
      name: "opencode-free-models",
    });
  } finally {
    await launched.close();
  }
});

test("turning OpenCode free models on adds the account with no sign-in", async () => {
  test.setTimeout(90_000);
  const launched = await launchApp({ prepareHome: openCodeStandInInHome });
  try {
    const { page } = launched;
    await expect(page.locator("[data-first-run-gate]")).toHaveAttribute(
      "data-first-run-gate",
      "open",
    );
    await chooseWhereFirstMateLives(page, "here");
    const chip = page.locator(`[data-connect-provider="${OPENCODE_FREE_PROVIDER_ID}"]`);
    await expect(chip).toBeVisible();
    await expect(chip).not.toHaveAttribute("aria-disabled", "true");
    await expect(page.locator(`[data-connect-install="${OPENCODE_FREE_PROVIDER_ID}"]`)).toHaveCount(
      0,
    );
    await chip.click();
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.infinitary.accounts.list())).filter(
            (account) => account.providerId === "opencode-free-models",
          ).length,
        { timeout: 20_000 },
      )
      .toBe(1);
    await expect(page.locator("input[type='password']")).toHaveCount(0);
  } finally {
    await launched.close();
  }
});
