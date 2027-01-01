import { type ElectronApplication, expect, test } from "@playwright/test";
import { HAS_APP_MENU } from "./desktop";
import { launchApp } from "./launch";
import { settingRow, settingsSection } from "./settings";
import { MAC_ONLY_TAG } from "./tags";
import { pressKey } from "./windowKeys";

/**
 * The fork's owner asked that About Infinitary "list the version we have made, not the app version
 * from upstream", under their rule that a fork feature sits behind a setting on by default. macOS
 * draws the panel and Electron answers no read of it, so the journey reads what the running app
 * tells the panel as the Settings switch is pressed.
 */

const VERSION = "0.8.24+20270101.1032";

/** What the app last told the About panel since the journey began to listen. */
const told = (app: ElectronApplication) =>
  app.evaluate(() => Reflect.get(globalThis, "toldAboutPanel"));

test("About Infinitary is told the build's full version until its Settings switch is turned off", {
  tag: MAC_ONLY_TAG,
}, async () => {
  test.skip(!HAS_APP_MENU, "a desktop whose window draws its own controls has no About item");
  const run = await launchApp({ packaged: true, version: VERSION });
  try {
    const { app, page } = run;
    await app.evaluate(({ app: electron }) => {
      const tell = electron.setAboutPanelOptions.bind(electron);
      electron.setAboutPanelOptions = (options) => {
        Reflect.set(globalThis, "toldAboutPanel", options);
        tell(options);
      };
    });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "General", exact: true }).click();
    await expect(settingsSection(page, "general")).toBeVisible();
    const control = settingRow(page, "about-build-version").getByRole("switch");
    await expect(control).toBeChecked();
    await pressKey(control, "Space");
    await expect.poll(() => told(app)).toEqual({});
    await pressKey(control, "Space");
    await expect.poll(() => told(app)).toEqual({ applicationVersion: VERSION, version: "" });
  } finally {
    await run.close();
  }
});
