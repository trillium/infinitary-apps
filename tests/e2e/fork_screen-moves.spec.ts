import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { ACTIONS } from "../../src/shared/actions";
import { screenMoveWords } from "../../src/shared/fork_screenActions";
import { FIRSTMATE_BY, MOVE_WORDS } from "../../src/shared/fork_screenMoves";
import * as m from "../../src/shared/i18n/messages.generated";
import { INBOX_WORDS } from "../../src/shared/integrations";
import { chromiumLaunchOptions } from "../helpers/browserChromiumTemp";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { seedMockModelCatalog } from "./accountFixtures";
import { endCommands, run, runEnv } from "./commandRun";
import { waitForFirstmateIdle } from "./crew";
import { cardBody, frameElement } from "./frames";
import { type LaunchedApp, launchApp } from "./launch";
import { mockModelsJson } from "./mockModels";
import { APP_CATALOG_PROMPT_MARKER, startMockProvider } from "./mockProvider";
import { heroShot } from "./pictures";
import { promptInput } from "./prompt";
import { feedLine } from "./rails";
import {
  SCREEN_ASKS_END,
  SCREEN_ASKS_MARKER,
  type ScreenAsk,
  screenMoveAsks,
} from "./scenarios/fork_screenMoveAsks";
import { settingsSection } from "./settings";
import { cardScroller, expectNoCard, showCard, shownEntry, stageAtRest } from "./stack";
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
 * - Data: a throwaway data folder with the mock provider's model list and two seeded cards, the first
 *   a long card of five headed sections.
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

/** The first test drives a connected program through the `show` tool, so one connects and is allowed on its card. */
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

// Same opt-in as the pair above: the row with no program connected, in its own box under its title.
if (process.env.INFINITARY_HERO === "1")
  test("the switch row's hero pair with no program connected", async () => {
    const userDataDir = scratchDir("infinitary-screen-moves-hero-alone-");
    const alone = await launchApp({ userDataDir, withMockProvider: true });
    try {
      await runFromSearch(alone.app, alone.page, "settings.integrations");
      const integrations = settingsSection(alone.page, "integrations");
      await frameElement(alone.page, "[data-frame-mount]").evaluateAll((frames) => {
        for (const frame of frames) frame.remove();
      });
      await heroShot(alone.app, alone.page, {
        region: integrations.locator("[data-connectors-section]"),
        name: "first-mate-moves-screens",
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
      const toRisk = await shell(line, ["screen", "scroll", screen, "Risk"]);
      expect(toRisk.exitCode, toRisk.stdout).toBe(0);
      await expect
        .poll(async () => (await placeOf(line, screen))?.heading, { timeout: 15_000 })
        .toBe("Risk");

      // An #anchor on a heading, on an element with no words, and a heading in a closed section.
      const toAnchor = await shell(line, ["screen", "scroll", screen, "#risk", "--instant"]);
      expect(toAnchor.exitCode, toAnchor.stdout).toBe(0);
      await expect
        .poll(async () => (await placeOf(line, screen))?.heading, { timeout: 15_000 })
        .toBe("Risk");
      await shell(line, ["screen", "scroll", screen, "#note", "--instant"]);
      await expect
        .poll(async () => (await placeOf(line, screen))?.heading, { timeout: 15_000 })
        .toBe("Before");
      expect((await placeOf(line, screen))?.top).toBeGreaterThan(0);
      const details = cardBody(screen === pageId ? tab : beside.page, LONG_TITLE).locator(
        "details",
      );
      expect(await details.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
      await shell(line, ["screen", "scroll", screen, HIDDEN]);
      await expect
        .poll(async () => (await placeOf(line, screen))?.heading, { timeout: 15_000 })
        .toBe(HIDDEN);
      expect(await details.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
      await details.evaluate((el) => {
        (el as HTMLDetailsElement).open = false;
      });

      // Instant to a fraction, then to the end and back to the top.
      await shell(line, ["screen", "scroll", screen, "0.5", "--instant"]);
      await expect
        .poll(async () => (await placeOf(line, screen))?.top, { timeout: 15_000 })
        .toBeCloseTo(0.5, 1);
      await shell(line, ["screen", "scroll", screen, "end", "--instant"]);
      await expect
        .poll(async () => (await placeOf(line, screen))?.at_end, { timeout: 15_000 })
        .toBe(true);
      await shell(line, ["screen", "scroll", screen, "top", "--instant"]);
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
    await shell(line, ["screen", "scroll", pageId, "end"]);
    expect(await tops(), "a smooth scroll passes through places on its way").toBeGreaterThan(2);
    await tab.emulateMedia({ reducedMotion: "reduce" });
    await forget();
    await shell(line, ["screen", "scroll", pageId, "top"]);
    expect(await tops(), "Reduce Motion cuts the scroll to its end").toBeLessThanOrEqual(1);
    expect((await placeOf(line, pageId))?.top, "and the scroll did reach the top").toBe(0);
    await tab.emulateMedia({ reducedMotion: "no-preference" });
    await forget();
    const moving = shell(line, ["screen", "scroll", pageId, "end"]);
    await expect.poll(tops, { intervals: [20] }).toBeGreaterThan(0);
    await tab.keyboard.press("Shift");
    await moving;
    expect((await placeOf(line, pageId))?.at_end, "a key stops the scroll where it is").toBe(false);
    await shell(line, ["screen", "scroll", pageId, "top", "--instant"]);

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

// Source: FORK-1875 part first-mate-moves, the captain's words: "show me ... on the MacBook" works without
// a connected program, and an agent can point at "how far down a card we are" with a smooth scroll; the
// plan's journey on a home whose first mate runs in the background beside a window and a web view page.
test("the first mate opens a task's record and a card on a watching page, pins it, scrolls to a heading and lets go on the person's key, and the switch off stops it, on a home that runs in the background", async () => {
  test.setTimeout(300_000);
  let seen: string[] = [];
  const provider = await startMockProvider({
    scenarios: [
      screenMoveAsks((results) => {
        seen = results;
      }),
    ],
  });
  const userDataDir = scratchDir("infinitary-screen-moves-firstmate-");
  seedMockModelCatalog(userDataDir, mockModelsJson(provider.port));
  const taskKey = seedCards(userDataDir);
  const port = await claimedPort();
  // The first mate and the web view run in the background; the window is beside them, and the page only watches.
  const ran = run(
    await runEnv(userDataDir, {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "watch",
    }),
  );
  await ran.started();
  const beside = await launchApp({ userDataDir });
  const browser = await chromium.launch(chromiumLaunchOptions({}));
  try {
    // No program is connected: the first mate's moves are on and their switch is in Settings all the same.
    const line = await commandLine(beside);
    const moves = settingsSection(beside.page, "integrations").locator("[data-connector-moves]");
    await expect(moves).toHaveAttribute("data-connector-moves", "on");
    await beside.page.keyboard.press("Escape");
    const tab = await (await browser.newContext()).newPage();
    await tab.goto(await linkOf(userDataDir, port));
    await expect(tab.locator("#root")).toContainText(LONG_TITLE, { timeout: 30_000 });
    const pageId = (await tab.evaluate(() =>
      sessionStorage.getItem("infinitary.pageScreenId"),
    )) as string;

    const ask = async (action: string, value: unknown) => {
      const input = promptInput(beside.page);
      await input.fill(APP_CATALOG_PROMPT_MARKER + JSON.stringify({ action, value }));
      await input.press("Enter");
      await waitForFirstmateIdle(beside.page);
    };
    const listed = async () => (await shell(line, ["screen", "list", "--json"])).stdout;
    // The first mate's own tool calls, in order, with the answers it was given.
    const asks = async (steps: ScreenAsk[]) => {
      const input = promptInput(beside.page);
      await input.fill(SCREEN_ASKS_MARKER + JSON.stringify(steps) + SCREEN_ASKS_END);
      await input.press("Enter");
      await expect.poll(() => seen.length, { timeout: 60_000 }).toBe(steps.length);
      const got = seen;
      seen = [];
      await waitForFirstmateIdle(beside.page);
      return got;
    };
    const change = (action: string, value: Record<string, unknown>): ScreenAsk => ({
      name: "app_change",
      args: { action, value, on_words: true, evidence: "captain requested catalog change" },
    });

    // A task's record, pinned, named as the first mate's.
    await ask("screen-show", { screen: pageId, task: taskKey, tab: "timeline", pin: true });
    await expect.poll(listed, { timeout: 30_000 }).toContain(`${taskKey} timeline`);
    expect(await listed()).toContain(`"pinned": "${FIRSTMATE_BY}"`);

    // A card, pinned, then a smooth scroll to a heading, read back as the heading in view.
    await ask("screen-show", { screen: pageId, card: LONG, pin: true });
    await expect(tab.locator("#root")).toContainText(LONG_TITLE);
    await expect(cardBody(tab, LONG_TITLE).locator("h2").first()).toBeVisible();
    await ask("screen-scroll", { screen: pageId, heading: "Risk" });
    await expect
      .poll(async () => (await placeOf(line, pageId))?.heading, { timeout: 15_000 })
      .toBe("Risk");
    // The first mate itself reads the screens and how far down the page is, as "how far down a card we are" asks.
    const [screensSaid, placeSaid] = await asks([
      { name: "app_state", args: { read: "screens" } },
      {
        name: "app_state",
        args: { read: "screen-place", args: { screen: pageId, headings: true } },
      },
    ]);
    expect(screensSaid).toContain(pageId);
    expect(screensSaid).toContain(`"card":"${LONG}"`);
    expect(screensSaid).toContain(`"pinned_by":"${FIRSTMATE_BY}"`);
    expect(screensSaid).toContain('"heading":"Risk"');
    expect(placeSaid).toContain("Risk");
    expect(placeSaid).toContain("Why");
    // A show that names a heading reaches it, and one whose heading is not there is done and says so.
    // Both pin again, so the person's key below still has the first mate's pin to lift.
    const [withHeading, missing] = await asks([
      change("screen-show", { screen: pageId, card: LONG, pin: true, at: { heading: "Why" } }),
      change("screen-show", { screen: pageId, card: LONG, pin: true, at: { heading: "Nope" } }),
    ]);
    type Answer = { answer?: { message?: string; warnings?: string[]; place?: Place } };
    const reached = (JSON.parse(withHeading ?? "") as Answer).answer;
    expect(reached?.place?.heading).toBe("Why");
    expect(reached?.warnings ?? []).toEqual([]);
    const gone = (JSON.parse(missing ?? "") as Answer).answer;
    expect(gone?.message).toBe("shown");
    expect(gone?.warnings).toEqual([MOVE_WORDS.noPoint("Nope")]);
    await expect
      .poll(async () => (await placeOf(line, pageId))?.heading, { timeout: 15_000 })
      .toBe("Why");
    await ask("screen-scroll", { screen: pageId, heading: "Risk" });
    await expect
      .poll(async () => (await placeOf(line, pageId))?.heading, { timeout: 15_000 })
      .toBe("Risk");
    // A raw request for the move runs as the captain and is refused, whatever it names.
    const raw = await shell(line, [
      "api",
      "inf:screens:show",
      pageId,
      JSON.stringify({ move: "show", card: LONG }),
    ]);
    expect(raw.exitCode, raw.stdout).not.toBe(0);
    // The activity line is the writer's own words for this page's computer and card, with no id in them.
    const row = (
      JSON.parse(await listed()) as { screens: { screen: string; on: string }[] }
    ).screens.find((one) => one.screen === pageId);
    const said = screenMoveWords(
      "screen-scroll",
      [pageId, { move: "scroll", to: { heading: "Risk" } }],
      [{ screen: pageId, on: row?.on ?? "", kind: "browser", card: LONG, visible: true, since: 0 }],
      () => LONG_TITLE,
    );
    expect(said).not.toContain(pageId);
    // The scroll to Risk was asked twice, so its line appears twice.
    await expect(feedLine(beside.page, said).first()).toBeVisible();

    // The person's own key on that page lets go of the first mate's pin, which is still held until then.
    expect(await listed()).toContain(`"pinned": "${FIRSTMATE_BY}"`);
    await tab.keyboard.press("Shift");
    await expect.poll(listed, { timeout: 15_000 }).not.toContain(`"pinned": "${FIRSTMATE_BY}"`);

    // With the switch off the first mate's move changes nothing. The turns run in order, so the
    // Activity line of a second change proves the refused scroll has been answered before the page is read.
    await runFromSearch(beside.app, beside.page, "settings.integrations");
    await moves.getByRole("switch").click();
    await expect(moves).toHaveAttribute("data-connector-moves", "off");
    await beside.page.keyboard.press("Escape");
    await ask("screen-scroll", { screen: pageId, edge: "top" });
    await ask("screen-show", { screen: pageId, task: taskKey, tab: "info" });
    await ask("notifications", { enabled: false });
    await expect(
      feedLine(beside.page, ACTIONS.notifications.done({ enabled: false })),
    ).toBeVisible();
    expect((await placeOf(line, pageId))?.heading, "the page stayed where it was").toBe("Risk");
    expect(await listed(), "the record was not opened").not.toContain(`${taskKey} info`);
  } finally {
    await browser.close();
    await beside.close();
    await provider.close();
  }
});
