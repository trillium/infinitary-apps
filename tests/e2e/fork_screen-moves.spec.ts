import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { MOVE_WORDS } from "../../src/shared/fork_screenMoves";
import type { CardView } from "../../src/shared/fork_screenView";
import * as m from "../../src/shared/i18n/messages.generated";
import { INBOX_WORDS } from "../../src/shared/integrations";
import { claimedPort } from "../helpers/claimedPort";
import { harbourChart, harbourPicture } from "../helpers/fork_harbourChart";
import { scratchDir } from "../helpers/scratchDirs";
import { seedMockModelCatalog } from "./accountFixtures";
import { seedCardMediaDirectory } from "./cardFixtures";
import { endCommands } from "./commandRun";
import { cardBody, frameElement } from "./frames";
import { type LaunchedApp, launchApp } from "./launch";
import { atRest } from "./layout";
import { mockModelsJson } from "./mockModels";
import { startMockProvider } from "./mockProvider";
import { heroShot, windowShot } from "./pictures";
import { settingsSection } from "./settings";
import {
  cardScroller,
  clickInBody,
  expectNoCard,
  showCard,
  shownCardFrame,
  shownEntry,
  stageAtRest,
} from "./stack";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * A program moves what a screen shows (docs/screens.md, "Moving what a screen shows"; FORK-1806, the
 * captain's ask for a command that drives any web view: "how far down a card we are, and the ability to
 * smooth scroll to a point").
 *
 * - Promised result: on a home whose first mate runs as a command, with Infinitary's window open beside
 *   it and a browser page that only watches, `screen list` names the page and the window with the long
 *   card in front; `screen place <id> --headings` reads how far down it is and its headings; `screen
 *   scroll` moves the page and the window to a heading, a fraction and the end, and each answers the new
 *   place; `screen show --pin` holds a card in front until the person's own key.
 * - Promised result (FORK-844, the captain's ask: "is it maximized? ... have a image maximized? All that
 *   information should be in there"): `screen place` and `screen list` say the card's size and the
 *   picture open over the window as the person changes them, and `screen show` sizes the card and opens,
 *   changes and closes a picture by its number, on the window and the page alike.
 * - Data: a throwaway data folder with the mock provider's model list and two seeded cards, the first
 *   a long card of five headed sections; the second test's long card holds three pictures instead.
 * - Completion signal: the terminal's output, and the screen rows' places.
 * - Platform prerequisites: `/bin/sh`; the hermetic launcher only.
 * - Shared resources: the command's own loopback web view on a claimed port; the command line is the one
 *   Settings shows, aimed at the scratch data folder with `INFINITARY_DATA`.
 */

test.afterEach(endCommands);

const LONG = "card-long";
const SHORT = "card-short";
const LONG_TITLE = "Read the whole change"; // i18n-exempt: test data
const SHORT_TITLE = "Another question"; // i18n-exempt: test data
const SECTIONS = ["Why", "What changed", "Before", "After", "Risk"];
const HIDDEN = "Hidden part"; // i18n-exempt: test data

function seedCards(userDataDir: string): string {
  const db = openDatabase(userDataDir);
  try {
    const task = seedTask(new TaskService({ db, strict: true }), {
      id: "moves-task",
      title: "Write the release notes", // i18n-exempt: test data
      status: "idle",
      startPolicy: "on-request",
      outcome: "Drafted.", // i18n-exempt: test data
    });
    const cards = new CardStore(db);
    const at = Date.now();
    const paragraphs = (count: number) =>
      "<p>The release moves in small steps so each one can be read on its own. </p>".repeat(count);
    const filler = paragraphs(14);
    cards.upsert({
      id: LONG,
      author: "crewmate",
      meta: "crewmate",
      priority: 30,
      title: LONG_TITLE,
      body: `${SECTIONS.map((name) => {
        const section = `<h2 id="${name.toLowerCase().replace(/ /g, "-")}">${name}</h2>`;
        // An element with an id and no words sits inside Before; a closed section ends the card.
        return name === "Before"
          ? `${section}${paragraphs(4)}<a id="note"></a>${paragraphs(10)}`
          : `${section}${filler}`;
      }).join(
        "",
      )}<details><summary>More</summary><h3 id="hidden-part">${HIDDEN}</h3>${filler}</details>`,
      status: "ready",
      createdAt: at,
      actions: [{ id: "ok", label: "Fine", variant: "primary", default: true }], // i18n-exempt: test data
    });
    cards.upsert({
      id: SHORT,
      author: "crewmate",
      meta: "crewmate",
      priority: 20,
      title: SHORT_TITLE,
      body: "<p>Short.</p>",
      status: "ready",
      createdAt: at - 1000,
      actions: [{ id: "ok", label: "Fine", variant: "primary", default: true }], // i18n-exempt: test data
    });
    return task.key;
  } finally {
    db.close();
  }
}

function shell(line: string, args: string[]): Promise<{ stdout: string; exitCode: number }> {
  const path = (process.env.PATH ?? "")
    .split(":")
    .filter((entry) => !entry.includes("Infinitary"))
    .join(":");
  return new Promise((done) => {
    execFile(
      "/bin/sh",
      ["-c", `${line} ${args.map((word) => `'${word}'`).join(" ")}`],
      { env: { PATH: path, HOME: process.env.HOME } },
      (error, stdout) =>
        done({ stdout, exitCode: error ? Number((error as { code?: number }).code ?? 1) : 0 }),
    );
  });
}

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

async function commandLine(shown: LaunchedApp): Promise<string> {
  const { app, page } = shown;
  await runFromSearch(app, page, "settings.integrations");
  const integrations = settingsSection(page, "integrations");
  const toggle = integrations.getByRole("switch", { name: INBOX_WORDS.toggle });
  if ((await toggle.getAttribute("aria-checked")) !== "true") {
    await focusOn(toggle);
    await pressKey(toggle, "Space");
  }
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  return (await integrations.locator("[data-inbox-line]").textContent()) ?? "";
}

/** Settings lists the switch row only once a program is connected, so one connects and is allowed on its card. */
async function connectProgram(shown: LaunchedApp, line: string): Promise<void> {
  const sent = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
  await shown.page.keyboard.press("Escape");
  await shell(line, ["mcp-call", "kiosk", sent]);
  const connect = m.settingsConnectorCardTitle({ service: "kiosk" });
  await showCard(shown.page, connect);
  await pressKey(
    shownEntry(shown.page).getByRole("button", {
      name: m.settingsConnectorCardAllow(),
      exact: true,
    }),
    "Enter",
  );
  await expectNoCard(shown.page, connect);
  await runFromSearch(shown.app, shown.page, "settings.integrations");
}

/**
 * The release note's hero pair, taken only when a run asks for it, in a test of its own so a
 * picture failure cannot hide the moves. The two hidden panel frames of a fresh window keep
 * the dark theme when the shot switches to light, which heroShot's every-frame wait never
 * sees settle; they sit outside the row's clip, so they are taken out before the shot.
 */
// Declared only on a run that asks for it: Linux refuses a journey that skips itself.
if (process.env.INFINITARY_HERO === "1")
  test("the switch row's hero pair", async () => {
    const userDataDir = scratchDir("infinitary-screen-moves-hero-");
    mkdirSync(join(userDataDir, "connector"), { recursive: true });
    // e2e-fixture: input -- Seed the saved connector file the way the connect card leaves it, which the app reads at start.
    writeFileSync(
      join(userDataDir, "connector", "connector.json"),
      JSON.stringify({
        version: 1,
        services: [
          {
            name: "duet",
            state: "connected",
            paused: false,
            abilities: ["read", "talk"],
            grants: [],
            asked: { abilities: ["read", "talk"], grants: [] },
            connectedAt: Date.now(),
            picks: [],
            channels: {},
          },
        ],
      }),
    );
    const alone = await launchApp({ userDataDir, withMockProvider: true });
    try {
      await runFromSearch(alone.app, alone.page, "settings.integrations");
      const integrations = settingsSection(alone.page, "integrations");
      await frameElement(alone.page, "[data-frame-mount]").evaluateAll((frames) => {
        for (const frame of frames) frame.remove();
      });
      await heroShot(alone.app, alone.page, {
        region: integrations.locator("[data-connector-moves]"),
        anchors: [integrations.locator("[data-connector-zoom]")],
        name: "programs-move-what-screens-show",
      });
    } finally {
      await alone.close();
    }
  });

type Place = { top: number; bottom: number; at_end: boolean; heading?: string };

async function placeOf(line: string, screen: string): Promise<Place | undefined> {
  const read = await shell(line, ["screen", "place", screen, "--json"]);
  if (read.exitCode !== 0) return undefined;
  return (JSON.parse(read.stdout) as { place?: Place }).place;
}

/**
 * A refused scroll leaves the card where it was, and the next place read then looks like a scroll to the
 * wrong point: the command refuses, sending nothing, when a busy computer takes more than 5 seconds to
 * say which program asked (docs/axi-commands.md, "The crew's programs"). So each scroll's answer is
 * checked, and a refusal fails with its own words.
 */
async function scroll(line: string, screen: string, ...point: string[]): Promise<void> {
  const answer = await shell(line, ["screen", "scroll", screen, ...point]);
  expect(answer.exitCode, answer.stdout).toBe(0);
}

async function windowScreenId(page: Page): Promise<string> {
  return (await page.evaluate(() => sessionStorage.getItem("infinitary.screenId"))) as string;
}

test("a program reads how far down a card is, scrolls it smoothly and pins a card, on a window and a watching page", async () => {
  test.setTimeout(300_000);
  const provider = await startMockProvider();
  const userDataDir = scratchDir("infinitary-screen-moves-");
  seedMockModelCatalog(userDataDir, mockModelsJson(provider.port));
  const taskKey = seedCards(userDataDir);
  const port = await claimedPort();
  // One process holds the window and serves the web view, so the page and the window read the same home.
  const beside = await launchApp({
    userDataDir,
    env: {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "watch",
    },
  });
  const browser = await chromium.launch();
  try {
    const line = await commandLine(beside);
    await connectProgram(beside, line);
    // The switch's row, on by default; a picture of it is kept when a run names where.
    const row = settingsSection(beside.page, "integrations").locator("[data-connector-moves]");
    await expect(row).toHaveAttribute("data-connector-moves", "on");
    const pictures = process.env.INFINITARY_SCREEN_MOVES_PICTURES;
    if (pictures) await row.screenshot({ path: join(pictures, "settings-moves-row.png") });
    const tab = await (await browser.newContext()).newPage();
    await tab.goto(await linkOf(userDataDir, port));
    await expect(tab.locator("#root")).toContainText(LONG_TITLE, { timeout: 30_000 });
    const pageId = (await tab.evaluate(() =>
      sessionStorage.getItem("infinitary.pageScreenId"),
    )) as string;
    expect(pageId).toMatch(/^page-/);
    const windowId = await windowScreenId(beside.page);
    // The connect steps left the window on Settings; leave it for the long card.
    await beside.page.keyboard.press("Escape");
    await showCard(beside.page, LONG_TITLE);
    await stageAtRest(beside.page);
    // A card's body draws in a frame of its own; the long card's headings show once it has.
    for (const page of [beside.page, tab]) {
      await expect(cardBody(page, LONG_TITLE).locator("h2").first()).toBeVisible();
    }

    // The page and the window both list with the long card in front and a place.
    await expect
      .poll(
        async () => {
          const listed = await shell(line, ["screen", "list", "--json"]);
          const rows =
            (JSON.parse(listed.stdout || "{}") as { screens?: { screen: string; shows: string }[] })
              .screens ?? [];
          return rows.filter((row) => [pageId, windowId].includes(row.screen) && row.shows === LONG)
            .length;
        },
        { timeout: 60_000 },
      )
      .toBe(2);

    for (const screen of [pageId, windowId]) {
      // Read: at the top, with every heading and its fraction.
      await expect
        .poll(() => placeOf(line, screen), { timeout: 30_000 })
        .toMatchObject({
          top: 0,
          at_end: false,
          heading: "Why",
        });
      const headings = await shell(line, ["screen", "place", screen, "--headings", "--json"]);
      const read = JSON.parse(headings.stdout) as {
        headings: { text: string; fraction?: number }[];
      };
      expect(read.headings.map((one) => one.text)).toEqual([...SECTIONS, HIDDEN]);
      // A heading in a closed section is not drawn, so it has no place in the card to name.
      expect(read.headings.find((one) => one.text === HIDDEN)?.fraction).toBeUndefined();
      expect(read.headings.find((one) => one.text === SECTIONS[0])?.fraction).toBeDefined();

      // Smooth scroll to a heading answers its place once the scroll stops.
      await scroll(line, screen, "Risk");
      await expect
        .poll(async () => (await placeOf(line, screen))?.heading, { timeout: 15_000 })
        .toBe("Risk");

      // An #anchor on a heading, on an element with no words, and a heading in a closed section.
      await scroll(line, screen, "#risk", "--instant");
      await expect
        .poll(async () => (await placeOf(line, screen))?.heading, { timeout: 15_000 })
        .toBe("Risk");
      await scroll(line, screen, "#note", "--instant");
      await expect
        .poll(async () => (await placeOf(line, screen))?.heading, { timeout: 15_000 })
        .toBe("Before");
      expect((await placeOf(line, screen))?.top).toBeGreaterThan(0);
      const details = cardBody(screen === pageId ? tab : beside.page, LONG_TITLE).locator(
        "details",
      );
      expect(await details.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
      await scroll(line, screen, HIDDEN);
      await expect
        .poll(async () => (await placeOf(line, screen))?.heading, { timeout: 15_000 })
        .toBe(HIDDEN);
      expect(await details.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
      await details.evaluate((el) => {
        (el as HTMLDetailsElement).open = false;
      });

      // Instant to a fraction, then to the end and back to the top.
      await scroll(line, screen, "0.5", "--instant");
      await expect
        .poll(async () => (await placeOf(line, screen))?.top, { timeout: 15_000 })
        .toBeCloseTo(0.5, 1);
      await scroll(line, screen, "end", "--instant");
      await expect
        .poll(async () => (await placeOf(line, screen))?.at_end, { timeout: 15_000 })
        .toBe(true);
      await scroll(line, screen, "top", "--instant");
      await expect
        .poll(async () => (await placeOf(line, screen))?.top, { timeout: 15_000 })
        .toBe(0);

      // A heading no card has is the caller's mistake.
      const none = await shell(line, ["screen", "scroll", screen, "No such section"]);
      expect(none.exitCode, none.stdout).toBe(2);
    }

    // Reduce Motion cuts a scroll on the page, and the person's own key stops a smooth one.
    const scroller = cardScroller(tab);
    await scroller.evaluate((el) => {
      const seen: number[] = [];
      (window as unknown as { tops?: number[] }).tops = seen;
      el.addEventListener("scroll", () => seen.push(el.scrollTop));
    });
    const tops = () =>
      tab.evaluate(() => new Set((window as unknown as { tops: number[] }).tops).size);
    const forget = () =>
      tab.evaluate(() => {
        (window as unknown as { tops: number[] }).tops.length = 0;
      });
    await forget();
    await scroll(line, pageId, "end");
    expect(await tops(), "a smooth scroll passes through places on its way").toBeGreaterThan(2);
    await tab.emulateMedia({ reducedMotion: "reduce" });
    await forget();
    await scroll(line, pageId, "top");
    expect(await tops(), "Reduce Motion cuts the scroll to its end").toBeLessThanOrEqual(1);
    expect((await placeOf(line, pageId))?.top, "and the scroll did reach the top").toBe(0);
    await tab.emulateMedia({ reducedMotion: "no-preference" });
    await forget();
    const moving = scroll(line, pageId, "end");
    await expect.poll(tops, { intervals: [20] }).toBeGreaterThan(0);
    await tab.keyboard.press("Shift");
    await moving;
    expect((await placeOf(line, pageId))?.at_end, "a key stops the scroll where it is").toBe(false);
    await scroll(line, pageId, "top", "--instant");

    // Pin the short card on the page: it stays in front until the person's own key.
    const pinned = await shell(line, ["screen", "show", pageId, "--card", SHORT, "--pin"]);
    expect(pinned.exitCode, pinned.stdout).toBe(0);
    await expect(tab.locator("#root")).toContainText(SHORT_TITLE);
    const rowsPinned = await shell(line, ["screen", "list", "--json"]);
    expect(rowsPinned.stdout).toContain('"pinned": "terminal"');
    // Another connected program's show on that page is refused, naming who pinned it.
    const other = await shell(line, [
      "mcp-call",
      "kiosk",
      JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "show", arguments: { screen: pageId, card: LONG } },
      }),
    ]);
    expect(other.stdout).toContain(MOVE_WORDS.pinnedBy("terminal"));
    await expect(tab.locator("#root")).toContainText(SHORT_TITLE);
    await tab.keyboard.press("Shift");
    await expect
      .poll(async () => (await shell(line, ["screen", "list", "--json"])).stdout, {
        timeout: 15_000,
      })
      .not.toContain('"pinned": "terminal"');
    // A task's record on its timeline tab, pinned: the row names the task and its tab.
    const record = await shell(line, [
      "screen",
      "show",
      pageId,
      "--task",
      taskKey,
      "--tab",
      "timeline",
      "--pin",
    ]);
    expect(record.exitCode, record.stdout).toBe(0);
    await expect
      .poll(async () => (await shell(line, ["screen", "list", "--json"])).stdout, {
        timeout: 15_000,
      })
      .toContain(`${taskKey} timeline`);
    // Showing the long card with --unpin lifts the pin, and the long card stays in front.
    const unpinned = await shell(line, ["screen", "show", pageId, "--card", LONG, "--unpin"]);
    expect(unpinned.exitCode, unpinned.stdout).toBe(0);
    await expect(tab.locator("#root")).toContainText(LONG_TITLE);
    await expect
      .poll(async () => (await shell(line, ["screen", "list", "--json"])).stdout, {
        timeout: 15_000,
      })
      .not.toContain('"pinned": "terminal"');
  } finally {
    await browser.close();
    await beside.close();
    await provider.close();
  }
});

const CHART_ID = "card-harbour-chart";
const CHART_TASK = "harbour-task";
const CHART = "Read the harbour chart"; // i18n-exempt: test data

/** One call of a tool by the connected program: its answer, or the words it was refused with. */
async function askTool(line: string, name: string, args: object): Promise<string> {
  const sent = { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name, arguments: args } };
  const { stdout } = await shell(line, ["mcp-call", "kiosk", JSON.stringify(sent)]);
  const { result } = JSON.parse(stdout) as { result: { content: { text: string }[] } };
  return result.content[0]?.text ?? "";
}

type Viewed = { front?: { card?: string }; place?: Place; view?: CardView };

test("a program reads and sets a card's size and its open picture, on a window and a watching page", async () => {
  test.setTimeout(300_000);
  const provider = await startMockProvider();
  const userDataDir = scratchDir("infinitary-screen-view-");
  seedMockModelCatalog(userDataDir, mockModelsJson(provider.port));
  const db = openDatabase(userDataDir);
  try {
    const cards = new CardStore(db);
    const at = Date.now();
    cards.upsert({
      // A wide page draws the maximized card in two columns, about half as tall, and halfway down it must still be short
      // of its end.
      ...harbourChart(seedCardMediaDirectory(userDataDir, CHART_TASK), CHART_TASK, 36),
      id: CHART_ID,
      author: "crewmate",
      meta: "crewmate",
      status: "ready",
      priority: 30,
      createdAt: at,
    });
    cards.upsert({
      id: SHORT,
      author: "crewmate",
      meta: "crewmate",
      priority: 20,
      title: SHORT_TITLE,
      body: "<p>Short.</p>",
      status: "ready",
      createdAt: at - 1000,
      actions: [{ id: "ok", label: "Fine", variant: "primary", default: true }], // i18n-exempt: test data
    });
  } finally {
    db.close();
  }
  const port = await claimedPort();
  const beside = await launchApp({
    userDataDir,
    env: {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "watch",
    },
  });
  const browser = await chromium.launch();
  try {
    const line = await commandLine(beside);
    await connectProgram(beside, line);
    const shownOn = async (screen: string): Promise<Viewed> => {
      const read = await shell(line, ["screen", "place", screen, "--json"]);
      return read.exitCode === 0 ? (JSON.parse(read.stdout) as Viewed) : {};
    };
    const show = async (screen: string, ...flags: string[]): Promise<Viewed> => {
      const out = await shell(line, [
        "screen",
        "show",
        screen,
        "--card",
        CHART_ID,
        ...flags,
        "--json",
      ]);
      expect(out.exitCode, out.stdout).toBe(0);
      return JSON.parse(out.stdout) as Viewed;
    };
    const viewerOn = (page: Page) =>
      page.getByRole("dialog", { name: m.uiPictureViewerPicturesFrom({ title: CHART }) });
    const captionOn = (page: Page) => viewerOn(page).locator("[data-picture-caption]");
    const maximizedOn = (page: Page) => page.locator("[data-card-layer][data-card-maximized]");

    // The person views the card in the window, and the terminal reads each change.
    const { page } = beside;
    const windowId = await windowScreenId(page);
    await page.keyboard.press("Escape");
    await showCard(page, CHART);
    await stageAtRest(page);
    const view = async () => (await shownOn(windowId)).view;
    const open = async () => (await view())?.open;
    await expect.poll(view).toEqual({ maximized: false, open: null });
    await pressKey(shownEntry(page).locator('[data-card-size-toggle="maximize"]'), "Enter");
    await expect.poll(async () => (await view())?.maximized).toBe(true);
    await pressKey(shownEntry(page).locator('[data-card-size-toggle="restore"]'), "Enter");
    await expect.poll(async () => (await view())?.maximized).toBe(false);
    const second = shownCardFrame(page).getByAltText(harbourPicture(2));
    await second.scrollIntoViewIfNeeded();
    await clickInBody(second);
    await expect(viewerOn(page)).toBeVisible();
    await expect.poll(open).toEqual({ kind: "picture", number: 2, of: 3 });
    await page.keyboard.press("ArrowRight");
    await expect.poll(open).toEqual({ kind: "picture", number: 3, of: 3 });
    const listed = JSON.parse((await shell(line, ["screen", "list", "--json"])).stdout) as {
      screens: { screen: string; maximized: unknown; open: string }[];
    };
    expect(listed.screens.find((one) => one.screen === windowId)).toMatchObject({
      maximized: false,
      open: "picture 3/3",
    });
    await page.keyboard.press("Escape");
    await expect(viewerOn(page)).toHaveCount(0);
    await expect.poll(open).toBeNull();
    await showCard(page, SHORT_TITLE);

    const tab = await (
      await browser.newContext({ viewport: { width: 1280, height: 800 } })
    ).newPage();
    await tab.goto(await linkOf(userDataDir, port));
    await expect(tab.locator("#root")).toContainText(CHART, { timeout: 30_000 });
    const pageId = (await tab.evaluate(() =>
      sessionStorage.getItem("infinitary.pageScreenId"),
    )) as string;

    const pictures = process.env.INFINITARY_SCREEN_MOVES_PICTURES;
    for (const [screen, on] of [
      [windowId, page],
      [pageId, tab],
    ] as const) {
      // One ask brings the card, maximizes it, goes halfway down and opens its second picture over it.
      const guided = await show(screen, "--maximize", "--at", "0.5", "--picture", "2", "--instant");
      const picture = (number: number) => ({ kind: "picture", number, of: 3 });
      expect(guided.front?.card).toBe(CHART_ID);
      expect(guided.view).toEqual({ maximized: true, open: picture(2) });
      // The room left below says the point was reached, not the card's end.
      expect(guided.place).toMatchObject({ top: expect.closeTo(0.5, 1), at_end: false });
      await expect(maximizedOn(on)).toBeVisible();
      await expect(captionOn(on)).toContainText(harbourPicture(2));
      await atRest(viewerOn(on));
      if (pictures)
        await windowShot(on, join(pictures, `${on === page ? "window" : "page"}-guided.png`));

      // A picture alone leaves the size, and a number the card has not is the caller's mistake.
      expect((await show(screen, "--picture", "3")).view).toEqual({
        maximized: true,
        open: picture(3),
      });
      await expect(captionOn(on)).toContainText(harbourPicture(3));
      const none = await shell(line, [
        "screen",
        "show",
        screen,
        "--card",
        CHART_ID,
        "--picture",
        "9",
      ]);
      expect(none.exitCode, none.stdout).toBe(2);
      expect(none.stdout).toContain(MOVE_WORDS.noPicture(9));
      await expect(captionOn(on)).toContainText(harbourPicture(3));

      // The card still stands where it was sent, past the moments its words took to draw at the new width.
      const closed = await show(screen, "--close-picture");
      expect(closed.view).toEqual({ maximized: true, open: null });
      expect(closed.place).toMatchObject({ top: expect.closeTo(0.5, 1), at_end: false });

      const back = await show(screen, "--restore", "--at", "0.3");
      expect(back.view).toEqual({ maximized: false, open: null });
      expect(back.place?.top).toBeCloseTo(0.3, 1);
      await expect(viewerOn(on)).toHaveCount(0);
      await expect(maximizedOn(on)).toHaveCount(0);
    }

    // A connected program does the same while the person's switch, on from the start, lets it.
    const asked = { screen: windowId, card: CHART_ID, maximized: true };
    expect(JSON.parse(await askTool(line, "show", { ...asked, picture: 1 })).view).toEqual({
      maximized: true,
      open: { kind: "picture", number: 1, of: 3 },
    });
    expect(
      JSON.parse(await askTool(line, "show", { ...asked, maximized: false, picture: null })).view,
    ).toEqual({ maximized: false, open: null });
    await runFromSearch(beside.app, page, "settings.integrations");
    const row = settingsSection(page, "integrations").locator("[data-connector-moves]");
    await expect(row).toHaveAttribute("data-connector-moves", "on");
    await focusOn(row.getByRole("switch"));
    await pressKey(row.getByRole("switch"), "Space");
    await expect(row).toHaveAttribute("data-connector-moves", "off");
    expect(await askTool(line, "show", { ...asked, screen: pageId })).toContain(MOVE_WORDS.off);
    await expect(maximizedOn(tab)).toHaveCount(0);
    const rows = JSON.parse(await askTool(line, "screens", {})) as {
      screens: { screen: string; view?: CardView }[];
    };
    expect(rows.screens.find((one) => one.screen === pageId)?.view).toEqual({
      maximized: false,
      open: null,
    });
  } finally {
    await browser.close();
    await beside.close();
    await provider.close();
  }
});
