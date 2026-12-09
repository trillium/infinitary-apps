import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { INFINITARY_COMMAND } from "../../src/core/integrations";
import { INBOX_WORDS } from "../../src/shared/integrations";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { settingsSection } from "./settings";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * The captain's outside command reaches this computer's window (docs/axi-commands.md,
 * "Infinitary from your terminal"; `infinitary-axi window`). The journey links the
 * command the way Settings does, runs it from a shell as a person's script would,
 * and reads the window's answer with the window open.
 *
 * - Promised result: `window commands` lists the window's commands, and `window run`
 *   of a command the list reports ready answers "ran" with the window open.
 *   Not walked here: the window closed answer ("no page"); destroying the window
 *   leaves its state answering, so that case needs its own journey.
 * - Also walked: the Subscriptions tab draws the Claude setup-token folder section,
 *   one of the fork's own features.
 * - Data: none beyond the mock provider's defaults.
 * - Completion signal: the shell's answers, read from the command's output.
 * - Platform prerequisites: `/bin/sh`; the hermetic launcher only.
 * - Shared resources: none; the link goes into a scratch folder through
 *   `INFINITARY_INBOX_LINK_DIR`, never the real `/usr/local/bin`.
 */

let launched: LaunchedApp | undefined;
test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

/**
 * The line Settings shows (`[data-inbox-line]`) run by `/bin/sh` as a person's
 * script runs it. The line names the scratch data folder with `INFINITARY_DATA`,
 * so the command reaches the launched app and never the runner's real folder.
 */
function run(line: string, args: string[]): Promise<{ stdout: string; exitCode: number }> {
  const path = (process.env.PATH ?? "")
    .split(":")
    .filter((entry) => !entry.includes("Infinitary"))
    .join(":");
  return new Promise((done) => {
    execFile(
      "/bin/sh",
      ["-c", `${line} ${args.join(" ")}`],
      { env: { PATH: path, HOME: process.env.HOME } },
      (error, stdout) =>
        done({ stdout, exitCode: error ? Number((error as { code?: number }).code ?? 1) : 0 }),
    );
  });
}

test("the outside command runs a window command with the window open", async () => {
  const linkDir = scratchDir("infinitary-window-link-");
  launched = await launchApp({
    withMockProvider: true,
    env: { INFINITARY_INBOX_LINK_DIR: linkDir },
  });
  const { app, page } = launched;

  // Link the command the way Settings does: the inbox's own link button.
  await runFromSearch(app, page, "settings.integrations");
  const integrations = settingsSection(page, "integrations");
  const toggle = integrations.getByRole("switch", { name: INBOX_WORDS.toggle });
  await focusOn(toggle);
  await pressKey(toggle, "Space");
  const link = integrations.getByRole("button", { name: INBOX_WORDS.link });
  await focusOn(link);
  await pressKey(link, "Enter");
  const linked = join(linkDir, INFINITARY_COMMAND);
  await expect.poll(() => existsSync(linked)).toBe(true);
  const line = (await integrations.locator("[data-inbox-line]").textContent()) ?? "";
  expect(line).toContain(INFINITARY_COMMAND);

  // The window is open: its commands list, and an outside run performs a command the list says is ready.
  const listed = await run(line, ["window", "commands"]);
  expect(listed.exitCode).toBe(0);
  expect(listed.stdout).toContain("cards.show-cards");

  const ran = await run(line, ["window", "run", "regions.next"]);
  expect(ran.exitCode, ran.stdout).toBe(0);
  expect(ran.stdout).toContain("result: ran");

  // The Subscriptions tab draws the setup-token folder section the fork adds.
  await page.getByRole("tab", { name: "Intelligence", exact: true }).click();
  await expect(
    settingsSection(page, "subscriptions").locator("[data-claude-token-folder]"),
  ).toBeVisible();
});
