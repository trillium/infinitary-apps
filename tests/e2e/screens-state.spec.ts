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
 * FORK-1160, the captain's words: "a feature that firstmate primary can run to
 * get the application state of any head that is being run, get this exact
 * head infinitary is running so that it can debug easier". The journey links
 * the outside command the way Settings does and runs the read the first
 * mate's `screens` read runs (`inf:screens:state`) from a shell, with the
 * window open.
 *
 * - Promised result: the bare read names the build this first mate runs and
 *   one row for this computer's window, live, with the build it runs; the
 *   named read asks that window for its own state and answers its size,
 *   what it shows, its link and its errors.
 * - Not walked here: another computer's window and a web page (their asks
 *   are src/core/devices/screenStates.test.ts's), and a phone.
 * - Data: a fresh scratch app.
 * - Completion signal: the shell's output, read as JSON.
 * - Platform prerequisites: `/bin/sh`; the hermetic launcher only.
 * - Shared resources: none; the link goes into a scratch folder through
 *   `INFINITARY_INBOX_LINK_DIR`, never the real `/usr/local/bin`.
 */

let launched: LaunchedApp | undefined;
test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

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

test("the first mate's state read answers this window's build and its own state", async () => {
  const linkDir = scratchDir("infinitary-screens-state-link-");
  launched = await launchApp({
    withMockProvider: true,
    env: { INFINITARY_INBOX_LINK_DIR: linkDir },
  });
  const { app, page } = launched;

  await runFromSearch(app, page, "settings.integrations");
  const integrations = settingsSection(page, "integrations");
  const toggle = integrations.getByRole("switch", { name: INBOX_WORDS.toggle });
  await focusOn(toggle);
  await pressKey(toggle, "Space");
  const link = integrations.getByRole("button", { name: INBOX_WORDS.link });
  await focusOn(link);
  await pressKey(link, "Enter");
  await expect.poll(() => existsSync(join(linkDir, INFINITARY_COMMAND))).toBe(true);
  const line = (await integrations.locator("[data-inbox-line]").textContent()) ?? "";
  await pressKey(page.locator("body"), "Escape");

  const bare = await run(line, ["api", "inf:screens:state", "--json"]);
  expect(bare.exitCode, bare.stdout).toBe(0);
  const read = JSON.parse(bare.stdout).value as {
    home: { computer: string; origin: string };
    screens: { screen: string; kind: string; reach: string; asks: boolean }[];
  };
  expect(read.home.computer).not.toBe("");
  const own = read.screens.find((row) => row.kind === "window" && row.reach === "live");
  expect(own?.asks).toBe(true);

  const named = await run(line, [
    "api",
    "inf:screens:state",
    `'{"screen":"${own?.screen}"}'`,
    "--json",
  ]);
  expect(named.exitCode, named.stdout).toBe(0);
  const state = JSON.parse(named.stdout).value.asked.state as {
    screen: string;
    build: { app: string; page?: string };
    window: { appWidth: number; theme: string };
    showing: { conversation: boolean };
    link: { state: string };
    errors: unknown[];
  };
  expect(state.screen).toBe(own?.screen);
  expect(state.build.app).not.toBe("");
  // The page's own commit is stamped into the built bundle, which a page loaded before an update would differ from.
  expect(state.build.page).toMatch(/^[a-f0-9]{40,64}$/);
  expect(state.window.appWidth).toBeGreaterThan(0);
  expect(["light", "dark"]).toContain(state.window.theme);
  expect(state.link.state).toBe("live");
  expect(Array.isArray(state.errors)).toBe(true);
});
