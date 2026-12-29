import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { openDatabase } from "../../src/core/storage/db";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { chromiumLaunchOptions } from "../helpers/browserChromiumTemp";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { heroShot } from "./pictures";
import { settingsSection } from "./settings";
import {
  observeTranscriptEntries,
  observeTranscriptRow,
  seedRunLog,
  seedTranscript,
} from "./transcriptFixtures";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * The read-only log page (docs/web-view.md, "The log page"; the captain's
 * "a tool where I can read your logs easier ... a web page ... exposing
 * your internal log over HTTP to authorized clients with authorized
 * grants"). A window makes a per-device link in Settings, Integrations,
 * a browser reads both tabs with it, and ending the link stops the page.
 */

let launched: LaunchedApp | undefined;
test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

test.setTimeout(180_000);
// biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured fixture signature.
test("a window makes a log link, a browser reads both logs with it, and ending the link stops it", async ({}) => {
  const port = await claimedPort();
  // A first mate transcript and a run.log the page can read, so each tab shows rows from a file.
  const userDataDir = scratchDir("infinitary-log-page-");
  const transcript = join(userDataDir, "main.jsonl");
  seedTranscript(transcript, observeTranscriptEntries(3));
  const db = openDatabase(userDataDir);
  new SettingsStore(db).setFirstmateSessionFile(transcript);
  db.close();
  seedRunLog(userDataDir, [
    "[crew] seeded host line",
    "[ticker] 5ms",
    "curl -H 'Authorization: Bearer abcdefghij1234567890' https://api.example.test",
  ]);
  launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    env: {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "full",
    },
  });
  const { app, page } = launched;
  await runFromSearch(app, page, "settings.integrations");
  const tab = settingsSection(page, "integrations");
  const section = tab.locator("[data-log-links-section]");
  await expect(section).toBeVisible();
  await expect(section.locator("[data-log-links-none]")).toBeVisible();
  await expect(section.locator("[data-log-links-web-view-off]")).toHaveCount(0);

  // Catch the copied link in the page instead of the computer's own clipboard.
  await page.evaluate(() => {
    const kept: string[] = [];
    (window as unknown as { copiedLinks: string[] }).copiedLinks = kept;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void kept.push(text) },
    });
  });
  await focusOn(section.getByRole("button", { name: m.settingsLogLinksNew() }));
  await pressKey(section.getByRole("button", { name: m.settingsLogLinksNew() }), "Enter");
  const name = section.getByRole("textbox", { name: m.settingsLogLinksName() });
  await name.fill("Reading phone");
  await pressKey(name, "Enter");
  await expect(section.locator("[data-log-link]")).toHaveCount(1);
  await expect(section.locator("[data-log-link]")).toContainText("Reading phone");

  // The link is copied; its key lives only in the fragment of that copy.
  const copied = await page.evaluate(
    () => (window as unknown as { copiedLinks: string[] }).copiedLinks.at(-1) ?? "",
  );
  expect(copied).toMatch(/^http:\/\/\S+\/log#key=[A-Za-z0-9_-]{32}$/);
  const link = copied.replace(/^http:\/\/[^/]+/, `http://127.0.0.1:${port}`);

  const browser = await chromium.launch(chromiumLaunchOptions({}));
  try {
    const reader = await browser.newContext({ viewport: { width: 1100, height: 760 } });
    const log = await reader.newPage();
    await log.goto(link);
    await expect(log.locator("#log-title")).toHaveText(m.settingsLogPageTitle());
    // The key leaves the address bar once the page holds it.
    await expect.poll(() => new URL(log.url()).hash).toBe("");
    await expect(log.locator("#log-live")).toHaveAttribute("data-state", "on");
    // The page holds the key in this browser's local storage until the link ends.
    expect(await log.evaluate(() => Object.keys(localStorage).length)).toBe(1);
    await expect(log.getByText(observeTranscriptRow(2))).toBeVisible();

    await log.keyboard.press("2");
    await expect(log.locator("#tab-host")).toHaveAttribute("aria-selected", "true");
    await expect(log.getByText("[crew] seeded host line")).toBeVisible();
    await expect(log.getByText("curl -H [redacted credential]")).toBeVisible();
    await expect(log.getByText("abcdefghij1234567890")).toHaveCount(0);
    await expect(log.getByText("[ticker] 5ms")).toHaveCount(0);
    await log.keyboard.press("1");
    await expect(log.locator("#tab-conversation")).toHaveAttribute("aria-selected", "true");
    await log.keyboard.press("/");
    await expect(log.locator("#log-filter")).toBeFocused();
    await log.keyboard.press("Escape");
    await log.keyboard.press("End");

    // A request without the key is refused, and the page reads only: a write is not offered.
    const base = `http://127.0.0.1:${port}`;
    expect((await fetch(`${base}/log/api/host`)).status).toBe(401);
    expect((await fetch(`${base}/log/api/conversation`)).status).toBe(401);
    expect((await fetch(`${base}/log/api/conversation`, { method: "POST" })).status).toBe(405);

    await focusOn(
      section.getByRole("button", { name: m.settingsLogLinksEndFor({ name: "Reading phone" }) }),
    );
    await pressKey(
      section.getByRole("button", { name: m.settingsLogLinksEndFor({ name: "Reading phone" }) }),
      "Enter",
    );
    await expect(section.locator("[data-log-link]")).toHaveCount(0);
    // The open page's next poll is refused and it forgets the key.
    await expect(log.locator("#log-live")).toHaveAttribute("data-state", "off", {
      timeout: 20_000,
    });
    await expect
      .poll(() => log.evaluate(() => Object.keys(localStorage).length), { timeout: 5_000 })
      .toBe(0);
  } finally {
    await browser.close();
  }

  if (process.env.INFINITARY_TASK_EVIDENCE_DIR) {
    await focusOn(section.getByRole("button", { name: m.settingsLogLinksNew() }));
    await pressKey(section.getByRole("button", { name: m.settingsLogLinksNew() }), "Enter");
    const device = section.getByRole("textbox", { name: m.settingsLogLinksName() });
    await device.fill("Reading phone");
    await pressKey(device, "Enter");
    await expect(section.locator("[data-log-link]")).toHaveCount(1);
    await resizeWindow(app, page, { width: 1200, height: 1100 });
    await heroShot(app, page, {
      region: section,
      anchors: [section.getByText(m.settingsLogLinksTitle(), { exact: true })],
      name: "first-mate-log-page",
    });
  }
});
