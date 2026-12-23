import { existsSync, readFileSync } from "node:fs";
import { type AddressInfo, connect, createServer, type Server, type Socket } from "node:net";
import { join } from "node:path";
import { chromium, expect, type Page, test } from "@playwright/test";
import { FILE_WORDS } from "@shared/composer";
import * as m from "@shared/i18n/messages.generated";
import { WEB_VIEW_NO_LINK_WORDS, WEB_VIEW_REFUSED_WORDS } from "@shared/webView";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { ADD_PROJECT_WORDS } from "../../src/renderer/src/settings/addProjectWords";
import type { Card } from "../../src/shared/cards";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { customApiFile } from "./customApi";
import { cardBody } from "./frames";
import { type LaunchedApp, launchApp } from "./launch";
import { settingRow } from "./settings";
import { pager, showCard, shownCard, stagePrepared } from "./stack";

/**
 * The web view (docs/web-view.md): the Mac that runs Infinitary serves the
 * window's own page, and a browser draws it and talks to the first mate
 * through that Mac. Opt-in by the run's setting, token to get in, loopback
 * unless the run names an address, the link shown once to a command and
 * never logged. A tab keeps its token, so a reload, the person's or the
 * page's own after a dropped connection, comes back connected.
 */

let launched: LaunchedApp | undefined;
let relay: Relay | undefined;
test.afterEach(async () => {
  await relay?.close();
  relay = undefined;
  await launched?.close();
  launched = undefined;
});

type Relay = {
  port: number;
  /** Cuts every connection through it, as a network that drops, and keeps listening. */
  cut(): void;
  close(): Promise<void>;
};

/** A loopback relay to the web view's port, so a test can drop a page's connection. */
async function startRelay(port: number): Promise<Relay> {
  const open = new Set<Socket>();
  const server: Server = createServer((inbound) => {
    const outbound = connect(port, "127.0.0.1");
    for (const end of [inbound, outbound]) {
      open.add(end);
      end.on("close", () => open.delete(end));
      end.on("error", () => end.destroy());
    }
    inbound.pipe(outbound).pipe(inbound);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const cut = () => {
    for (const end of open) end.destroy();
  };
  return {
    port: (server.address() as AddressInfo).port,
    cut,
    close: () =>
      new Promise((resolve) => {
        cut();
        server.close(() => resolve());
      }),
  };
}

/** Asks the run for its link as the command the log names does: once, with the key it wrote. */
async function askLink(app: LaunchedApp, port: number): Promise<Response> {
  const keyFile = join(app.userDataDir, "web-view", "key");
  for (let attempt = 0; attempt < 200; attempt++) {
    if (existsSync(keyFile)) {
      const [name, value] = readFileSync(keyFile, "utf8").trim().split(": ");
      return fetch(`http://127.0.0.1:${port}/web-view/link`, {
        method: "POST",
        headers: { [name as string]: value as string },
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The web view wrote no key for its link.");
}

/** What a page that works never does: throw, fetch a missing or refused file, or break the content policy. */
function collectFailures(page: Page): string[] {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
  });
  page.on("console", (message) => {
    if (message.text().includes("violates the following Content Security Policy"))
      failures.push(message.text());
  });
  return failures;
}

async function linkOf(app: LaunchedApp, port: number): Promise<string> {
  const answer = await askLink(app, port);
  expect(answer.status).toBe(200);
  const link = (await answer.text()).trim().split("\n")[0] ?? "";
  // Shown once: a second ask is refused.
  expect((await askLink(app, port)).status).toBe(410);
  return link;
}

test.setTimeout(180_000);
// biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured fixture signature.
test("a browser opens the window's page from the Mac and uses it", async ({}, testInfo) => {
  const port = await claimedPort();
  launched = await launchApp({
    env: {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "full",
    },
  });
  const link = await linkOf(launched, port);
  expect(link).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#token=\S+$/);
  const browser = await chromium.launch();
  try {
    // One browser profile, so the tabs below share everything a browser
    // shares between tabs; a tab's session storage is its own.
    const tabs = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await tabs.newPage();
    // A page over plain http at a private address is not a secure context, so
    // the browser leaves these out; the page must still draw and work.
    await page.addInitScript(() => {
      Object.defineProperty(crypto, "randomUUID", { value: undefined });
      Object.defineProperty(navigator, "clipboard", { value: undefined });
    });
    const failures = collectFailures(page);
    await page.goto(link);
    // The stage's card is drawn from state the Mac answered over the socket.
    await expect(page.locator("#root")).toContainText("Activity", { timeout: 30_000 });
    // The token left the address bar once it had been used.
    expect(page.url()).not.toContain("token");
    await page.screenshot({ path: testInfo.outputPath("web-view.png") });
    // Nothing the page needs is missing or blocked: no 404, no refused font, no thrown error.
    expect(failures).toEqual([]);

    // A page's own errors reach the host's log with the page's address and id,
    // and the read endpoint serves them for the run's token alone.
    const token = /#token=(\S+)/.exec(link)?.[1] ?? "";
    await page.evaluate(() => {
      console.error("deliberate console error");
      setTimeout(() => {
        throw new Error("deliberate uncaught error");
      }, 0);
    });
    const logsAt = `http://127.0.0.1:${port}/web-view/client-logs?refresh=1`;
    expect((await fetch(logsAt)).status).toBe(401);
    await expect
      .poll(
        async () => {
          const answer = await fetch(logsAt, { headers: { authorization: `Bearer ${token}` } });
          return JSON.stringify(await answer.json());
        },
        { timeout: 15_000 },
      )
      .toContain("deliberate uncaught error");
    const log = readFileSync(join(launched.diagnosticsDir, "main.stdout.log"), "utf8");
    // The log names the command that shows the link, never the link or its token.
    expect(log).toContain("web view: show its link once with: curl");
    expect(log).not.toContain(token);
    expect(log).toMatch(
      /web view client \[127\.0\.0\.1 page=\w+\] error: deliberate console error/,
    );
    expect(log).toMatch(
      /web view client \[127\.0\.0\.1 page=\w+\] uncaught: .*deliberate uncaught error/,
    );

    // The person reloads the tab: it comes back connected with no new link,
    // and the token stays out of the address bar.
    const beforeReload = failures.length;
    await page.reload();
    await expect(page.locator("#root")).toContainText("Activity", { timeout: 30_000 });
    expect(page.url()).not.toContain("token");
    expect(failures.slice(beforeReload)).toEqual([]);

    // The connection drops and returns: the page reloads itself, since it
    // missed pushes, and comes back connected. The relay stands in for
    // another address of this Mac whose network drops.
    relay = await startRelay(port);
    const dropped = await tabs.newPage();
    await dropped.goto(`http://127.0.0.1:${relay.port}/#token=${token}`);
    await expect(dropped.locator("#root")).toContainText("Activity", { timeout: 30_000 });
    const reloaded = dropped.waitForEvent("load", { timeout: 30_000 });
    relay.cut();
    await reloaded;
    await expect(dropped.locator("#root")).toContainText("Activity", { timeout: 30_000 });
    expect(dropped.url()).not.toContain("token");
    expect(readFileSync(join(launched.diagnosticsDir, "main.stdout.log"), "utf8")).not.toContain(
      token,
    );

    // A page without the token gets nothing but the page's own words, even
    // as another tab of the browser that keeps it.
    const bare = await tabs.newPage();
    await bare.goto(`http://127.0.0.1:${port}/`);
    await expect(bare.locator("#root")).toContainText(WEB_VIEW_NO_LINK_WORDS);
    // A wrong token is refused.
    const wrong = await tabs.newPage();
    await wrong.goto(`http://127.0.0.1:${port}/#token=nope`);
    await expect(wrong.locator("#root")).toContainText(WEB_VIEW_REFUSED_WORDS);

    // Infinitary starts again with a new token: the tab's kept token is
    // refused once and then forgotten, so the next load asks for a link.
    // The tab finds the refusal itself, on its retry after the dropped
    // connection, and reloads (webBridge.ts, comeBack), so the test waits for
    // that load's words: a reload of its own here would race the tab's, and
    // whichever came second would find the token already forgotten.
    const earlier = launched;
    launched = undefined;
    await earlier.close();
    launched = await launchApp({
      env: {
        INFINITARY_WEB_VIEW: "1",
        INFINITARY_WEB_VIEW_PORT: String(port),
        INFINITARY_WEB_VIEW_REACH: "full",
      },
    });
    await linkOf(launched, port);
    await expect(page.locator("#root")).toContainText(WEB_VIEW_REFUSED_WORDS, { timeout: 30_000 });
    await page.reload();
    await expect(page.locator("#root")).toContainText(WEB_VIEW_NO_LINK_WORDS);
  } finally {
    await browser.close();
  }
});

const IPHONE_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const PHONE = { width: 402, height: 874 } as const;
const TABLE_HEADS = ["Part", "Owner", "State", "Branch", "Checks", "Review", "Notes"];
const TABLE_CARD = "Every part and where it stands";
const WRAPPING_MESSAGE =
  "A message long enough to wrap onto a second line at the width of a phone, with words to spare";
const FIT_LABEL = "Fit the phone";
const CHOICE_CARD = "Which way should the page fit?";

/** Two cards in the stack before the app starts: a decision, then a note with a seven-column table. */
function seedPhoneCards(userDataDir: string): void {
  const rows = [1, 2, 3]
    .map(
      (n) =>
        `<tr>${TABLE_HEADS.map((_, at) => `<td>${at === 3 ? `inf/branch-${n}` : "a long cell of words"}</td>`).join("")}</tr>`,
    )
    .join("");
  const table = `<table data-phone-table=""><thead><tr>${TABLE_HEADS.map((head) => `<th>${head}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`;
  const base = {
    author: "crewmate",
    meta: "crewmate",
    status: "ready",
    createdAt: Date.now(),
  } as const;
  const db = openDatabase(userDataDir);
  try {
    const store = new CardStore(db);
    store.upsert({
      ...base,
      id: "card-phone-table",
      priority: 20,
      title: TABLE_CARD,
      body: `<p>Seven columns.</p>${table}`,
      actions: [],
    } as Card);
    store.upsert({
      ...base,
      id: "card-phone-choice",
      priority: 30,
      title: CHOICE_CARD,
      body: "<p>Pick one.</p>",
      actions: [
        { id: "fit", label: FIT_LABEL, default: true },
        { id: "asis", label: "Leave as is" },
      ],
    } as Card);
  } finally {
    db.close();
  }
}

async function openedPage(
  link: string,
  contextOptions: Parameters<Awaited<ReturnType<typeof chromium.launch>>["newContext"]>[0],
) {
  const browser = await chromium.launch();
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  await page.addInitScript(() => {
    Object.defineProperty(crypto, "randomUUID", { value: undefined });
    Object.defineProperty(navigator, "clipboard", { value: undefined });
  });
  await page.goto(link);
  return { browser, page };
}

// Source: the captain's ask that phones be fine in the web view (FORK-30, part
// fit-phone-width): at 402 x 874 the page does not overflow, a tap answers a
// card, no key is taught where there is no keyboard, a wide table scrolls
// inside its card, and Settings is a list, then a page, with Back. The same
// page in a computer's browser keeps its keys and its tabs.
// biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured fixture signature.
test("a phone's browser fits the page and a tap answers a card", async ({}, testInfo) => {
  const port = await claimedPort();
  const userDataDir = scratchDir("web-view-phone");
  seedPhoneCards(userDataDir);
  launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    env: {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "full",
    },
  });
  const link = await linkOf(launched, port);
  const phone = await openedPage(link, {
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
    userAgent: IPHONE_AGENT,
  });
  const { page } = phone;
  try {
    // A card's body draws in a frame whose fonts come over the app's own scheme, which a browser
    // lacks ("Not done" in docs/web-view.md); the page's own files are what is held to no failure.
    const everyFailure = collectFailures(page);
    const failures = {
      toEqual: (none: string[]) =>
        expect(everyFailure.filter((line) => !line.includes("app-frame://"))).toEqual(none),
    };
    await expect(shownCard(page, CHOICE_CARD)).toBeVisible({ timeout: 30_000 });
    expect(page.url()).not.toContain("token");
    failures.toEqual([]);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth);
    expect(await overflow()).toBeLessThanOrEqual(PHONE.width);
    await page.screenshot({ path: testInfo.outputPath("web-view-phone-home.png") });

    // No key is drawn, taught or reminded where there is no keyboard to press one.
    const keyMarks = () =>
      page.evaluate(
        () =>
          document.querySelectorAll("kbd, [data-button-key], [data-key-reminder], [data-next-keys]")
            .length,
      );
    expect(await keyMarks()).toBe(0);
    // The page never puts the caret in the message box itself: on a phone that raises the on-screen keyboard
    // over the box and the card's buttons (Mobile Safari, FORK-119); only a tap does.
    const messageBox = page.getByPlaceholder(m.shellPromptMessageFirstMate());
    await expect(messageBox).toBeVisible();
    await expect(messageBox).not.toBeFocused();

    // The table's card: the page does not grow, and the table scrolls inside the body.
    await expect(pager(page, 2)).toBeVisible();
    await showCard(page, TABLE_CARD);
    expect(await keyMarks()).toBe(0);
    const bodyWithTable = cardBody(page, TABLE_CARD).locator("[data-phone-table]");
    await expect(bodyWithTable).toBeVisible();
    const scroll = await bodyWithTable.evaluate((table) => {
      const before = table.scrollLeft;
      table.scrollLeft = 80;
      return { wider: table.scrollWidth > table.clientWidth, moved: table.scrollLeft > before };
    });
    expect(scroll).toEqual({ wider: true, moved: true });
    expect(await overflow()).toBeLessThanOrEqual(PHONE.width);
    await page.screenshot({ path: testInfo.outputPath("web-view-phone-table.png") });
    await showCard(page, CHOICE_CARD);
    // A tap while the stage is still changing cards lands on the card that is leaving.
    await stagePrepared(page);

    // A tap answers the decision: the page says which choice the Mac took, and the note stays.
    await page.getByRole("button", { name: FIT_LABEL }).tap();
    await expect(page.locator("#root")).toContainText(
      m.shellConversationChose({ label: FIT_LABEL }),
      {
        timeout: 15_000,
      },
    );
    await expect(page.getByRole("button", { name: FIT_LABEL })).toHaveCount(0);
    await expect(messageBox).not.toBeFocused();
    expect(await keyMarks()).toBe(0);
    await showCard(page, TABLE_CARD);

    // A message long enough to wrap raises the foot row's hint on a computer: a phone gets none.
    const box = messageBox;
    await box.fill(WRAPPING_MESSAGE);
    await expect(box).toHaveValue(/spare$/);
    const foot = page.locator("[data-voice-input-foot]");
    await expect(foot).toBeVisible();
    await page
      .locator("[data-voice-input-shell]")
      .screenshot({ path: testInfo.outputPath("web-view-phone-wrapped-message.png") });
    await expect(foot.locator("kbd")).toHaveCount(0);
    expect(await keyMarks()).toBe(0);
    // Without the hint the send button stays at the row's end, where a computer's keeps it.
    const footBox = await foot.boundingBox();
    const sendBox = await foot.locator("button").last().boundingBox();
    expect((sendBox?.x ?? 0) + (sendBox?.width ?? 0) / 2).toBeGreaterThan(
      (footBox?.x ?? 0) + (footBox?.width ?? 0) / 2,
    );
    // A tap on the send button sends it: the first mate's core records the typed words as the captain's last message.
    // The field empties as soon as send is pressed and refills if the core refuses, so it proves nothing alone.
    await foot.locator("button").last().tap();
    await expect
      .poll(() => page.evaluate(async () => (await window.infinitary.conversation.lastTurn())?.you))
      .toBe(WRAPPING_MESSAGE);
    await expect(box).toHaveValue("");
    // A tap on send is the person's own gesture: the caret, and so the keyboard, stays in the box.
    await expect(box).toBeFocused();
    expect(await keyMarks()).toBe(0);

    // The person taps away from the box; what Settings leaves behind must not put the caret back.
    await box.blur();

    // Settings: the list in the iPhone app's names and order, then a page at the full width, then Back.
    await page.getByRole("button", { name: "Settings", exact: true }).tap();
    const rows = page.locator("[data-settings-row]");
    await expect(rows).toHaveText([
      "General",
      "Appearance",
      "Projects",
      "Intelligence",
      "Runbooks",
      "Usage",
      "Automation",
      "Integrations",
      "Devices",
    ]);
    await expect(page.locator("[data-settings-tabs]")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("web-view-phone-settings.png") });
    await rows.nth(0).tap();
    const section = page.locator("[data-settings-section]");
    await expect(section).toBeVisible();
    // Beside a tab column the page was a fifth of the width; alone it takes most of it.
    const pageWidth = await page.evaluate(() => innerWidth);
    expect(((await section.boundingBox())?.width ?? 0) * 1.25).toBeGreaterThan(pageWidth);
    expect(await overflow()).toBeLessThanOrEqual(PHONE.width);
    // General's Dictation row draws no key cap where no key can be pressed.
    expect(await keyMarks()).toBe(0);
    await page.screenshot({ path: testInfo.outputPath("web-view-phone-settings-page.png") });
    await page.getByRole("button", { name: "Back" }).tap();
    await expect(rows.first()).toBeVisible();
    await page.getByRole("button", { name: "Back" }).tap();
    await expect(page.locator("[data-settings-row]")).toHaveCount(0);
    await expect(messageBox).not.toBeFocused();
    failures.toEqual([]);
  } finally {
    await phone.browser.close();
  }

  // The same page in a computer's browser at the smallest Mac window keeps its keys and its tabs.
  const desk = await openedPage(link, { viewport: { width: 960, height: 640 } });
  try {
    await expect(shownCard(desk.page, TABLE_CARD)).toBeVisible({ timeout: 30_000 });
    expect(await desk.page.locator("kbd, [data-button-key]").count()).toBeGreaterThan(0);
    await desk.page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(desk.page.getByRole("tablist", { name: "Settings sections" })).toBeVisible();
    await expect(desk.page.locator("[data-settings-row]")).toHaveCount(0);
  } finally {
    await desk.browser.close();
  }
});

// Source: the captain's ask that phones be fine (FORK-30, part fit-phone-width): the first-run
// welcome heading was cut off on both sides at 402 px.
// biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured fixture signature.
test("a phone's browser draws the welcome heading within its width", async ({}, testInfo) => {
  const port = await claimedPort();
  launched = await launchApp({
    env: {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "full",
    },
  });
  const link = await linkOf(launched, port);
  const phone = await openedPage(link, {
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
    userAgent: IPHONE_AGENT,
  });
  try {
    const title = phone.page.locator("[data-gate-title]");
    await expect(title).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(async () => {
        const box = await title.boundingBox();
        return box ? [box.x >= 0, box.x + box.width <= PHONE.width, box.width > 300] : [];
      })
      .toEqual([true, true, true]);
    // The heading's own words are not clipped: no line of it is wider than its box.
    expect(await title.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await phone.page.screenshot({ path: testInfo.outputPath("web-view-phone-welcome.png") });
  } finally {
    await phone.browser.close();
  }
});

// Source: a folder picker pressed in the web view said "Could not open the folder picker. Please
// try again.", which no retry can change from a browser (FORK-148): each Settings picker says it
// is not available in the web view, in the page's own words, and never asks the Mac for it.
// The message box's Add files sent its picker request and showed nothing (FORK-190): it says so too.
// biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured fixture signature.
test("a phone's browser says the folder and file pickers are not available there", async ({}, testInfo) => {
  const port = await claimedPort();
  launched = await launchApp({
    withMockProvider: true,
    env: {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "full",
    },
  });
  const link = await linkOf(launched, port);
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: PHONE,
      isMobile: true,
      hasTouch: true,
      userAgent: IPHONE_AGENT,
    });
    const page = await context.newPage();
    const asked: string[] = [];
    page.on("websocket", (socket) =>
      socket.on("framesent", ({ payload }) => {
        const frame = JSON.parse(String(payload)) as { kind?: string; channel?: string };
        if (frame.kind === "invoke" && frame.channel) asked.push(frame.channel);
      }),
    );
    await page.goto(link);
    await page
      .locator("[data-voice-input-shell]")
      .getByRole("button", { name: FILE_WORDS.add, exact: true })
      .tap({ timeout: 30_000 });
    await expect(page.locator('[data-composer-notice="file-picker-web-view"]')).toContainText(
      m.composerFilePickerWebView(),
    );
    await page.screenshot({ path: testInfo.outputPath("web-view-phone-file-picker.png") });

    await page.getByRole("button", { name: "Settings", exact: true }).tap();
    await page.locator('[data-settings-row="projects"]').tap();
    const folderWords = m.settingsProjectsFolderPickerWebView();

    const add = page.locator("[data-add-project]");
    await add.getByRole("button", { name: ADD_PROJECT_WORDS.folderHere }).tap();
    await expect(add.getByRole("status")).toHaveText(folderWords);
    await page.screenshot({ path: testInfo.outputPath("web-view-phone-folder-picker.png") });

    const projectsFolder = settingRow(page, "projects-folder");
    await projectsFolder.getByRole("button", { name: m.settingsProjectsFolderChoose() }).tap();
    await expect(projectsFolder.getByRole("alert")).toHaveText(folderWords);

    await page.getByRole("button", { name: "Back" }).tap();
    await page.locator('[data-settings-row="subscriptions"]').tap();
    const file = customApiFile(page);
    await file.choose.tap();
    await expect(file.row.getByRole("alert")).toHaveText(m.accountsCustomApiFilePickerWebView());

    // The listener hears the page's requests, so no picker request among them is not a deaf listener.
    expect(asked).toContain("inf:repos:folder");
    expect(
      asked.filter(
        (channel) => channel.startsWith("inf:app:choose-") || channel === "inf:files:choose",
      ),
    ).toEqual([]);
  } finally {
    await browser.close();
  }
});
