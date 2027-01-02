import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { seedMockModelCatalog } from "./accountFixtures";
import { closeApp, launchApp } from "./launch";
import { mockModelsJson } from "./mockModels";
import { startMockProvider } from "./mockProvider";
import { settingsSection } from "./settings";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * The log names each function that took long (docs/fork_slow-calls.md; the ask: "we can just say,
 * hey, this function was called, it took this long to return ... in the whole application").
 *
 * - Promised result: the built app, started as a person starts it, writes lines naming slow
 *   functions of its first mate's side and of its window to `logs/slow-calls.log`, and the
 *   Settings row's choice is kept.
 * - Data: a throwaway data folder with the mock provider's model list. A fresh home's start makes
 *   its database in one call, far past 16 ms; the window is made slow by a focus that takes 60 ms.
 * - Completion signal: the lines in the file, and the row's checked choice after a restart.
 * - Platform prerequisites: the hermetic launcher only.
 * - Shared resources: none.
 */
test("the built app logs which function was slow, in the first mate's side and the window", async () => {
  test.setTimeout(180_000);
  const provider = await startMockProvider();
  const userDataDir = scratchDir("infinitary-slow-calls-");
  seedMockModelCatalog(userDataDir, mockModelsJson(provider.port));
  const lines = () => {
    try {
      return readFileSync(join(userDataDir, "logs", "slow-calls.log"), "utf8").split("\n");
    } catch {
      return [];
    }
  };
  const named = (folder: string) =>
    lines().filter((line) =>
      new RegExp(`^\\S+Z \\[slow\\] .+ (?:took|ran) \\d+ ms .*\\(${folder}/\\S+\\.tsx?\\)$`).test(
        line,
      ),
    );
  const row = { name: m.settingsSlowCallsFrom({ ms: "100" }), exact: true };

  const first = await launchApp({ userDataDir });
  await expect.poll(() => named("(?:core|main)").length).toBeGreaterThan(0);
  await first.page.evaluate(() => {
    const focus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function slowly(...args) {
      const until = performance.now() + 60;
      while (performance.now() < until);
      return focus.apply(this, args);
    };
  });
  await runFromSearch(first.app, first.page, "settings.open");
  await expect.poll(() => named("renderer/src").length).toBeGreaterThan(0);

  const choice = settingsSection(first.page, "general").getByRole("radio", row);
  await expect(choice).not.toBeChecked();
  await focusOn(choice);
  await pressKey(choice, "Space");
  await expect(choice).toBeChecked();
  await closeApp(first.app);

  const second = await launchApp({ userDataDir });
  await runFromSearch(second.app, second.page, "settings.open");
  await expect(settingsSection(second.page, "general").getByRole("radio", row)).toBeChecked();
  await closeApp(second.app);
});
