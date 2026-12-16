import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { OPENCODE_FREE_PROVIDER_ID } from "../../src/shared/opencode";
import { scratchDir } from "../helpers/scratchDirs";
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

const STAND_IN = join(import.meta.dirname, "../helpers/opencodeStandIn.ts");

function standInOnPath(): { PATH: string } {
  const home = scratchDir("infinitary-opencode-chip-");
  const bin = join(home, "bin");
  mkdirSync(bin);
  const scenario = join(home, "scenario.json");
  const log = join(home, "opencode-log.jsonl");
  writeFileSync(scenario, JSON.stringify({ turns: [] }));
  writeFileSync(log, "");
  const program = join(bin, "opencode");
  writeFileSync(
    program,
    `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(STAND_IN)} ${JSON.stringify(scenario)} ${JSON.stringify(log)}\n`,
  );
  chmodSync(program, 0o755);
  return { PATH: `${bin}:${process.env.PATH ?? ""}` };
}

test("a missing OpenCode program greys the chip and links the install page", async () => {
  test.setTimeout(90_000);
  const launched = await launchApp();
  try {
    const { app, page } = launched;
    await expect(page.locator("[data-first-run-gate]")).toHaveAttribute("data-first-run-gate", "open");
    await chooseWhereFirstMateLives(page, "here");
    const chip = page.locator(`[data-connect-provider="${OPENCODE_FREE_PROVIDER_ID}"]`);
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAttribute("aria-disabled", "true");
    const link = page.locator(`[data-connect-install="${OPENCODE_FREE_PROVIDER_ID}"]`);
    await expect(link).toHaveText(m.accountsOpenCodeInstallLink());
    await expect(link).toHaveAttribute("href", "https://opencode.ai/download");
    await resizeWindow(app, page, { width: 1280, height: 900 });
    await heroShot(app, page, {
      region: page.locator('[data-connect-group="crew"]'),
      anchors: [chip, link],
      name: "opencode-free-models",
    });
  } finally {
    await launched.close();
  }
});

test("turning OpenCode free models on adds the account with no sign-in", async () => {
  test.setTimeout(90_000);
  const launched = await launchApp({ env: standInOnPath() });
  try {
    const { page } = launched;
    await expect(page.locator("[data-first-run-gate]")).toHaveAttribute("data-first-run-gate", "open");
    await chooseWhereFirstMateLives(page, "here");
    const chip = page.locator(`[data-connect-provider="${OPENCODE_FREE_PROVIDER_ID}"]`);
    await expect(chip).toBeVisible();
    await expect(chip).not.toHaveAttribute("aria-disabled", "true");
    await expect(page.locator(`[data-connect-install="${OPENCODE_FREE_PROVIDER_ID}"]`)).toHaveCount(0);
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
