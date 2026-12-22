import { type ExecFileException, execFile } from "node:child_process";
import { createRequire } from "node:module";
import type { BrowserType } from "@playwright/test";
import { scratchDir } from "./scratchDirs";

/**
 * Five times a first download's 24 s on a Mac, Chromium's headless shell and
 * WebKit together (docs/test-cohorts.md, "Budgets"). The installer stops by
 * it on the wall clock, which always comes before its hook's limit on the
 * load clock, so the installer never outlives its hook.
 */
const DOWNLOAD_LIMIT = 120_000;

/** The installing hook's limit: the download's, and 5 s for its error to arrive first. */
export const ENGINE_INSTALL_BUDGET = DOWNLOAD_LIMIT + 5_000;

/**
 * Installs the engines a test launches from Playwright's library into
 * Playwright's cache, with the project's own Playwright, where they are not
 * there yet. A computer that never installed them, or installed them for
 * another Playwright version, then runs the test instead of failing at its
 * launch. CI installs them before its tests (`.github/actions/browser-chromium`),
 * so there the install finds them, downloads nothing and takes about a second.
 * Throws, naming the command that installs them by hand, when it fails.
 */
export async function installEngines(engines: readonly BrowserType[]): Promise<void> {
  const names = engines.map((engine) => engine.name());
  // A headless launch starts Chromium's headless shell, never the full browser.
  const args = ["install", ...(names.includes("chromium") ? ["--only-shell"] : []), ...names];
  const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
  const run = await new Promise<{
    error: ExecFileException | null;
    stdout: string;
    stderr: string;
  }>((resolve) => {
    execFile(
      process.execPath,
      [cli, ...args],
      {
        env: {
          ...process.env,
          // An install otherwise also deletes each cached browser that no
          // Playwright copy it has seen install uses, which can be one another
          // working copy on this computer launches.
          PLAYWRIGHT_SKIP_BROWSER_GC: "1",
          // A stopped installer never reaches its own removal of its download
          // folder, so it downloads into one the file's cleanup removes.
          TMPDIR: scratchDir("playwright-install-"),
        },
        timeout: DOWNLOAD_LIMIT,
        maxBuffer: 16 * 1024 * 1024,
      },
      (error, stdout, stderr) => resolve({ error, stdout, stderr }),
    );
  });
  if (run.error) {
    // Its errors, once each: the installer repeats them for each retry, between stack frames.
    const errors = new Set(
      `${run.stderr}\n${run.stdout}`
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.startsWith("Error")),
    );
    const said = run.error.killed
      ? `no end within ${DOWNLOAD_LIMIT / 1000} s`
      : [...errors].join(" ") || run.error.message;
    throw new Error(
      `Playwright could not install ${names.join(" and ")}: ${said}. Install ${names.length > 1 ? "them" : "it"} with \`pnpm exec playwright ${args.join(" ")}\`.`,
    );
  }
  // Only a download says this, so a run's log names the computer that lacked an engine.
  for (const line of run.stdout.split("\n")) {
    if (line.includes(" downloaded to ")) console.log(`[playwright] ${line.trim()}`);
  }
}
