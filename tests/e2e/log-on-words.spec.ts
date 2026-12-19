import { join } from "node:path";
import { type Browser, chromium, expect, type Page, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody } from "./frames";
import { type LaunchedApp, launchApp } from "./launch";
import { APP_CATALOG_PROMPT_MARKER, MOCK_FM_DONE_TEXT } from "./mockProvider";
import { promptInput } from "./prompt";
import { expectNoCard, showCard } from "./stack";
import { seedRunLog } from "./transcriptFixtures";
import { focusOn, pressKey } from "./windowKeys";

/**
 * The captain's ask that log links be made for them: their words open the log
 * in the browser of the computer they type at, and one press of the card's
 * button opens it on the device that presses, each browser taking a link of
 * its own that is never shown (docs/web-view.md, "The log page").
 * Data: the first mate on the mock provider with its web view on loopback,
 * and a second app joined to it as a window, both on this computer with their
 * own data. The system browser is a recorder; a real Chromium opens what it
 * was handed, as the system would.
 * Completion signal: the log's rows in Chromium, each link's last read, and
 * the stack.
 * Prerequisites: Electron and the built renderer; no account or network.
 */
const apps: LaunchedApp[] = [];
let browser: Browser | undefined;
test.afterEach(async () => {
  await browser?.close();
  browser = undefined;
  for (const app of apps.splice(0).reverse()) await app.close().catch(() => {});
});

const CARD = "Open the log on this device";
const PASS = /#open=([A-Za-z0-9_-]{32})$/;

async function say(app: LaunchedApp, text: string, call: Record<string, unknown>) {
  const input = promptInput(app.page);
  await input.fill(`${text} ${APP_CATALOG_PROMPT_MARKER}${JSON.stringify(call)}`);
  await input.press("Enter");
  await expect(input).toHaveValue("", { timeout: 60_000 });
}

/** The first mate's turn on words that said `text` has ended, so any act it made has landed. */
async function answered(home: LaunchedApp, text: string) {
  await expect
    .poll(
      async () => {
        const turn = await home.page.evaluate(() => window.infinitary.conversation.lastTurn());
        return (turn?.you ?? "").includes(text) && turn?.reply?.text === MOCK_FM_DONE_TEXT;
      },
      { timeout: 60_000 },
    )
    .toBe(true);
}

const recordOpens = (launched: LaunchedApp) =>
  launched.app.evaluate(({ shell }) => {
    const recorded: string[] = [];
    (globalThis as { __fmOpened?: string[] }).__fmOpened = recorded;
    shell.openExternal = async (url: string) => {
      recorded.push(url);
    };
  });
const opened = (launched: LaunchedApp) =>
  launched.app.evaluate(() => (globalThis as { __fmOpened?: string[] }).__fmOpened ?? []);

const links = (home: LaunchedApp) =>
  home.page.evaluate(async () =>
    (await window.infinitary.integrations.logLinks()).links.map(({ name, lastRead }) => ({
      name,
      read: lastRead !== null,
    })),
  );

/** Everything the home tells its windows: no pass or key may be in it. */
const told = (home: LaunchedApp) =>
  home.page.evaluate(async () =>
    JSON.stringify([
      await window.infinitary.feed.recent(),
      await window.infinitary.conversation.lastTurn(),
      await window.infinitary.integrations.logLinks(),
      document.documentElement.outerHTML,
    ]),
  );

/** A browser that keeps nothing from any other device. */
async function freshPage(): Promise<Page> {
  browser ??= await chromium.launch();
  const reader = await browser.newContext({ viewport: { width: 1100, height: 760 } });
  return reader.newPage();
}

/** Opens an address as the device's own browser would. */
async function openIn(device: string, address: string): Promise<Page> {
  const log = await freshPage();
  await log.goto(address);
  await expect(log.locator("#log-live"), `${device}'s log is live`).toHaveAttribute(
    "data-state",
    "on",
  );
  return log;
}

test("words open the log in the browser of the computer they came from, one press opens it on the device that presses, and nothing opens with the web view off", async () => {
  test.setTimeout(240_000);
  const port = await claimedPort();
  const homeDir = scratchDir("infinitary-log-on-words-");
  seedRunLog(homeDir, ["[crew] seeded host line"]);
  const home = await launchApp({
    userDataDir: homeDir,
    withMockProvider: true,
    env: {
      INFINITARY_DEVICE_NAME: "Desk",
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
    },
  });
  apps.push(home);
  const invite = await home.page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));
  const studio = await launchApp({
    withMockProvider: true,
    env: { INFINITARY_DEVICE_NAME: "MacBook" },
  });
  apps.push(studio);
  // Joining starts the window over, so its answer may never return to this page.
  await studio.page.evaluate((link) => {
    void window.infinitary.devices.join(link);
  }, invite.link);
  await expect(studio.page.locator("[data-remote-control]")).toHaveAttribute(
    "data-remote-control",
    "in-reach",
    { timeout: 30_000 },
  );
  await recordOpens(home);
  await recordOpens(studio);

  await test.step("words typed on the MacBook open the log there, whose browser keeps its own link", async () => {
    await say(studio, "find a way to open your log for me", {
      action: "open-log",
      value: {},
      from: "turn",
    });
    await expect.poll(() => opened(studio), { timeout: 60_000 }).toHaveLength(1);
    const address = (await opened(studio))[0] ?? "";
    const pass = PASS.exec(address)?.[1] ?? "";
    expect(address).toBe(`http://127.0.0.1:${port}/log#open=${pass}`);

    const log = await openIn("MacBook", address);
    await expect(log.getByText("find a way to open your log for me").first()).toBeVisible();
    await expect.poll(() => new URL(log.url()).hash).toBe("");
    await log.keyboard.press("2");
    await expect(log.getByText("[crew] seeded host line")).toBeVisible();

    await answered(home, "find a way to open your log for me");
    expect(await links(home)).toEqual([{ name: "MacBook", read: true }]);
    expect(await opened(home)).toEqual([]);
    await expectNoCard(studio.page, CARD);

    // Its own later visit needs nothing in the address, and the pass opens nothing for anyone else.
    await log.goto(`http://127.0.0.1:${port}/log`);
    await expect(log.locator("#log-live")).toHaveAttribute("data-state", "on");
    const key = await log.evaluate(() => Object.values(localStorage)[0] as string);
    const stranger = await freshPage();
    await stranger.goto(address);
    await expect(stranger.locator("#log-message")).toHaveText(m.settingsLogPagePassUsed());
    await expect(stranger.locator("#log-older")).toBeHidden();
    const said = await told(home);
    expect(said).not.toContain(pass);
    expect(said).not.toContain(key);
    if (process.env.INFINITARY_TASK_EVIDENCE_DIR) {
      const dir = process.env.INFINITARY_TASK_EVIDENCE_DIR;
      await log.screenshot({ path: join(dir, "log-opened-on-words.png") });
      await stranger.screenshot({ path: join(dir, "log-pass-used.png") });
    }
  });

  await test.step("with no words cited a card goes up, and pressing it opens the log on the device that pressed", async () => {
    await say(studio, "put the log where I can press it", { action: "open-log", value: {} });
    await answered(home, "put the log where I can press it");
    expect(await opened(studio)).toHaveLength(1);
    await showCard(home.page, CARD);
    await expect(cardBody(home.page, CARD).getByText("read-only link")).toBeVisible();
    if (process.env.INFINITARY_TASK_EVIDENCE_DIR)
      await home.page.screenshot({
        path: join(process.env.INFINITARY_TASK_EVIDENCE_DIR, "open-log-card.png"),
      });
    const press = home.page.getByRole("button", { name: "Open the log", exact: true });
    await focusOn(press);
    await pressKey(press, "Enter");
    await expect.poll(() => opened(home), { timeout: 30_000 }).toHaveLength(1);
    expect(await opened(studio)).toHaveLength(1);
    await openIn("Desk", (await opened(home))[0] ?? "");
    await expect
      .poll(() => links(home))
      .toEqual([
        { name: "MacBook", read: true },
        { name: "Desk", read: true },
      ]);
    await expectNoCard(home.page, CARD);
  });

  await test.step("with the web view off the same words open nothing, make no link and ask for no press", async () => {
    await home.page.evaluate(() => window.infinitary.webView.set(false));
    await say(studio, "open your log once more", { action: "open-log", value: {}, from: "turn" });
    await answered(home, "open your log once more");
    expect(await opened(studio)).toHaveLength(1);
    expect(await links(home)).toHaveLength(2);
    await expectNoCard(studio.page, CARD);
  });
});
