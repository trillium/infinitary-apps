import { join } from "node:path";
import { type Browser, chromium, expect, type Page, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { OPEN_LOG_CARD } from "@shared/logActions";
import { chromiumLaunchOptions } from "../helpers/browserChromiumTemp";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody } from "./frames";
import { type LaunchedApp, launchApp } from "./launch";
import { APP_CATALOG_PROMPT_MARKER } from "./mockProvider";
import { opened, recordOpens } from "./openedAddresses";
import { windowShot } from "./pictures";
import { promptInput } from "./prompt";
import { HOME_TURN_HELD_ASK, homeTurnHeld } from "./scenarios/homeTurnHeld";
import { expectNoCard, showCard } from "./stack";
import { seedRunLog } from "./transcriptFixtures";
import { focusOn, pressKey } from "./windowKeys";
import { answered, say } from "./windowWords";

/**
 * The captain's ask that log links be made for them: their words open the log
 * in the browser of the computer they type at, and one press of the card's
 * button opens it on the device that presses, or on the one whose words press
 * it, each browser taking a link of its own that is never shown (docs/web-view.md, "The log page").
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

const CARD = OPEN_LOG_CARD.title;
const PASS = /#open=([A-Za-z0-9_-]{32})$/;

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
  browser ??= await chromium.launch(chromiumLaunchOptions({}));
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
    scenarios: [homeTurnHeld],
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
  let macBookLog: Page | undefined;
  let deskLog: Page | undefined;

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

    // A browser with no link and no pass is told to ask, before any link made by hand.
    const unlinked = await freshPage();
    await unlinked.goto(`http://127.0.0.1:${port}/log`);
    await expect(unlinked.locator("#log-message")).toHaveText(m.settingsLogPageNeedsLink());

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
      await unlinked.screenshot({ path: join(dir, "log-needs-link.png") });
    }
  });

  await test.step("words typed at home that name the MacBook open the log there again, whose new link replaces its first", async () => {
    await say(home, "open your log on the MacBook", {
      action: "open-log",
      value: { on: "macbook" },
      from: "turn",
    });
    await expect.poll(() => opened(studio), { timeout: 60_000 }).toHaveLength(2);
    macBookLog = await openIn("MacBook", (await opened(studio))[1] ?? "");
    await answered(home, "open your log on the MacBook");
    expect(await opened(home)).toEqual([]);
    await expect.poll(() => links(home)).toEqual([{ name: "MacBook", read: true }]);
  });

  await test.step("with no words cited a card goes up, and pressing it opens the log on the device that pressed", async () => {
    await say(studio, "put the log where I can press it", { action: "open-log", value: {} });
    await answered(home, "put the log where I can press it");
    expect(await opened(studio)).toHaveLength(2);
    await showCard(home.page, CARD);
    await expect(cardBody(home.page, CARD).getByText("read-only link")).toBeVisible();
    if (process.env.INFINITARY_TASK_EVIDENCE_DIR) {
      await windowShot(
        home.page,
        join(process.env.INFINITARY_TASK_EVIDENCE_DIR, "open-log-card.png"),
      );
    }
    const press = home.page.getByRole("button", { name: OPEN_LOG_CARD.label, exact: true });
    await focusOn(press);
    await pressKey(press, "Enter");
    await expect.poll(() => opened(home), { timeout: 30_000 }).toHaveLength(1);
    expect(await opened(studio)).toHaveLength(2);
    deskLog = await openIn("Desk", (await opened(home))[0] ?? "");
    await expect
      .poll(() => links(home))
      .toEqual([
        { name: "MacBook", read: true },
        { name: "Desk", read: true },
      ]);
    await expectNoCard(home.page, CARD);
  });

  await test.step("words that press the card's button, joining a turn begun at home, open the log on the computer they were typed on and leave the home's link", async () => {
    await say(studio, "put the log's button up again", { action: "open-log", value: {} });
    await answered(home, "put the log's button up again");
    const card = await home.page.evaluate(
      async (title) => (await window.infinitary.cards.list()).find((one) => one.title === title),
      CARD,
    );
    if (!card) throw new Error("The log's card is not up");
    const input = promptInput(home.page);
    await input.fill(HOME_TURN_HELD_ASK);
    await input.press("Enter");
    await expect.poll(() => home.mockProvider?.heldThreadAnswers(), { timeout: 30_000 }).toBe(1);
    await say(studio, "press Open the log for me", {
      action: "card-press",
      value: {
        card: card.id,
        version: `${card.offerId ?? ""}/${card.lifecycleId ?? ""}`,
        button: "open-log",
      },
      from: "turn",
    });
    await expect
      .poll(async () => {
        const turn = await home.page.evaluate(() => window.infinitary.conversation.lastTurn());
        return [turn?.previous?.you, turn?.you].map(
          (you) => you?.split(` ${APP_CATALOG_PROMPT_MARKER}`)[0],
        );
      })
      .toEqual([HOME_TURN_HELD_ASK, "press Open the log for me"]);
    home.mockProvider?.releaseThreadAnswer();
    await expect.poll(() => opened(studio), { timeout: 60_000 }).toHaveLength(3);
    const address = (await opened(studio))[2] ?? "";
    await openIn("MacBook", address);
    await answered(home, "press Open the log for me");
    expect(await opened(home)).toHaveLength(1);
    // The link is the MacBook's: it ends that browser's earlier one, and the home's browser reads on.
    if (!macBookLog || !deskLog) throw new Error("The earlier steps opened no log");
    await macBookLog.reload();
    await expect(macBookLog.locator("#log-message")).toHaveText(m.settingsLogPageNeedsLink());
    await deskLog.reload();
    await expect(deskLog.locator("#log-live")).toHaveAttribute("data-state", "on");
    expect(await told(home)).not.toContain(PASS.exec(address)?.[1] ?? address);
    await expectNoCard(studio.page, CARD);
  });

  await test.step("with the web view off the same words open nothing, make no link and ask for no press", async () => {
    await home.page.evaluate(() => window.infinitary.webView.set(false));
    await say(studio, "open your log once more", { action: "open-log", value: {}, from: "turn" });
    await answered(home, "open your log once more");
    expect(await opened(studio)).toHaveLength(3);
    expect(await links(home)).toHaveLength(2);
    await expectNoCard(studio.page, CARD);
  });
});
