import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { INFINITARY_COMMAND } from "../../src/core/integrations";
import { INBOX_WORDS } from "../../src/shared/integrations";
import { WINDOW_RUN_WORDS } from "../../src/shared/windowRun";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { seedMockModelCatalog } from "./accountFixtures";
import { endCommands, run, runEnv } from "./commandRun";
import { type LaunchedApp, launchApp } from "./launch";
import { mockModelsJson } from "./mockModels";
import { startMockProvider } from "./mockProvider";
import { settingsSection } from "./settings";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * A web view page is a screen of its own (docs/screens.md, "A web view page" and "A run on a
 * screen"; FORK-1806, the captain's ask for a command that drives any web view).
 *
 * - Promised result: on a home whose first mate runs as a command, with Infinitary's window open
 *   beside it and a browser page on its web view that only watches, `window commands --on
 *   page-<id>` lists the page's commands, and `window run settings.keyboard --on page-<id>` and
 *   `--on browser` open Keyboard settings in that page alone; a command that presses is refused
 *   in the watching page's words, and an id no page has exits 2. Before this the same run
 *   answered "Infinitary is not open on a browser", since the window beside holds no page.
 * - Data: a throwaway data folder with the mock provider's model list; the page's id is read from
 *   its tab's session storage.
 * - Completion signal: the shell's exit codes and output, and which page shows Keyboard settings.
 * - Platform prerequisites: `/bin/sh`; the hermetic launcher only.
 * - Shared resources: the command's own loopback web view on a claimed port; the command's link goes
 *   into a scratch folder through `INFINITARY_INBOX_LINK_DIR`, never the real `/usr/local/bin`.
 */

test.afterEach(endCommands);

function shell(line: string, args: string[]): Promise<{ stdout: string; exitCode: number }> {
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

/** The link the command's web view shows once to whoever holds its key file. */
async function linkOf(userDataDir: string, port: number): Promise<string> {
  const keyFile = join(userDataDir, "web-view", "key");
  await expect.poll(() => existsSync(keyFile), { timeout: 60_000 }).toBe(true);
  const [name, value] = readFileSync(keyFile, "utf8").trim().split(": ");
  const answer = await fetch(`http://127.0.0.1:${port}/web-view/link`, {
    method: "POST",
    headers: { [name as string]: value as string },
  });
  expect(answer.status).toBe(200);
  return (await answer.text()).trim().split("\n")[0] ?? "";
}

async function commandLine(shown: LaunchedApp, linkDir: string): Promise<string> {
  const { app, page } = shown;
  await runFromSearch(app, page, "settings.integrations");
  const integrations = settingsSection(page, "integrations");
  const toggle = integrations.getByRole("switch", { name: INBOX_WORDS.toggle });
  if ((await toggle.getAttribute("aria-checked")) !== "true") {
    await focusOn(toggle);
    await pressKey(toggle, "Space");
  }
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  const link = integrations.getByRole("button", { name: INBOX_WORDS.link });
  await focusOn(link);
  await pressKey(link, "Enter");
  await expect.poll(() => existsSync(join(linkDir, INFINITARY_COMMAND))).toBe(true);
  return (await integrations.locator("[data-inbox-line]").textContent()) ?? "";
}

test("a watching web view page is a screen the command runs on by its id, on a home that runs in the background", async () => {
  test.setTimeout(240_000);
  const provider = await startMockProvider();
  const linkDir = scratchDir("infinitary-page-screens-link-");
  const userDataDir = scratchDir("infinitary-page-screens-");
  seedMockModelCatalog(userDataDir, mockModelsJson(provider.port));
  const port = await claimedPort();
  const ran = run(
    await runEnv(userDataDir, {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "watch",
    }),
  );
  await ran.started();
  const beside = await launchApp({ userDataDir, env: { INFINITARY_INBOX_LINK_DIR: linkDir } });
  const browser = await chromium.launch();
  try {
    const line = await commandLine(beside, linkDir);
    const tab = await (await browser.newContext()).newPage();
    await tab.goto(await linkOf(userDataDir, port));
    await expect(tab.locator("#root")).toContainText("Activity", { timeout: 30_000 });
    const pageId = await tab.evaluate(() => sessionStorage.getItem("infinitary.pageScreenId"));
    expect(pageId).toMatch(/^page-/);

    // The page lists its commands although the window beside the command holds no page.
    await expect
      .poll(
        async () => (await shell(line, ["window", "commands", "--on", pageId as string])).exitCode,
        {
          timeout: 30_000,
        },
      )
      .toBe(0);

    const opened = await shell(line, [
      "window",
      "run",
      "settings.keyboard",
      "--on",
      pageId as string,
    ]);
    expect(opened.exitCode, opened.stdout).toBe(0);
    await expect(settingsSection(tab, "keyboard")).toBeVisible();
    await expect(settingsSection(beside.page, "keyboard")).toHaveCount(0);

    const viaBrowser = await shell(line, [
      "window",
      "run",
      "settings.integrations",
      "--on",
      "browser",
    ]);
    expect(viaBrowser.exitCode, viaBrowser.stdout).toBe(0);
    await expect(settingsSection(tab, "integrations")).toBeVisible();

    // The watching page takes no press, and says so.
    const pressed = await shell(line, ["window", "run", "cards.done", "--on", pageId as string]);
    expect(pressed.exitCode, pressed.stdout).toBe(1);
    expect(pressed.stdout).toContain(WINDOW_RUN_WORDS.watchOnly("cards.done"));

    const unknown = await shell(line, ["window", "run", "settings.keyboard", "--on", "page-nope"]);
    expect(unknown.exitCode, unknown.stdout).toBe(2);
  } finally {
    await browser.close();
    await beside.close();
    await provider.close();
  }
});
