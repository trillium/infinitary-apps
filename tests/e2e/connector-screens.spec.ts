import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { INFINITARY_COMMAND } from "../../src/core/integrations";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import type { Card } from "../../src/shared/cards";
import * as m from "../../src/shared/i18n/messages.generated";
import { INBOX_WORDS } from "../../src/shared/integrations";
import type { CardView } from "../../src/shared/screens";
import { harbourChart, harbourPicture } from "../helpers/harbourChart";
import { scratchDir } from "../helpers/scratchDirs";
import { seedCardMediaDirectory } from "./cardFixtures";
import { type LaunchedApp, launchApp } from "./launch";
import { atRest } from "./layout";
import { windowShot } from "./pictures";
import { settingsSection } from "./settings";
import {
  clickInBody,
  expectNoCard,
  showCard,
  shownCard,
  shownCardFrame,
  shownEntry,
} from "./stack";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * A program the captain allowed reads which card each screen shows and acts on
 * it (docs/screens.md). The journey seeds two decisions, links the command the
 * way Settings does, allows a service on its connect card, and calls the
 * connector's tools from a shell as that program would.
 *
 * - Promised result: `screens` names this window with the card it shows in
 *   front and that card's choices; `show_card` brings the other card to the
 *   front of this window; `choose` draws the pressed choice on the window's
 *   button before the card leaves; a window that goes leaves the list.
 *   `screens` says how the window views its card (its size, how far down it
 *   is, the picture open over the window) as the person changes it, and
 *   `show_card` sets the same; the switch in Settings starts on, and turned
 *   off refuses both until it is on again.
 * - Also walked: the connect card lists the screens ability.
 * - Not walked here: a phone's screen (the phone journey's Screens part), and
 *   the ability's gate and an older screen (src/core/connector/connectorScreens.test.ts).
 * - Data: two seeded decisions, each with its own buttons, and a long chart
 *   card with three pictures kept as the host keeps a card's pictures.
 * - Completion signal: the tools' answers read from the shell, and the stage.
 * - Platform prerequisites: `/bin/sh`; the hermetic launcher only.
 * - Shared resources: none; the link goes into a scratch folder through
 *   `INFINITARY_INBOX_LINK_DIR`, never the real `/usr/local/bin`.
 */

const SERVICE = "kiosk";
const RELEASE: Card = {
  id: "card-release-window",
  title: "Choose the release window",
  author: "firstmate",
  meta: "firstmate",
  status: "ready",
  priority: 20,
  createdAt: 1_797_000_000_000,
  body: "<p>Choose when to publish the release. The support team can cover either window.</p>",
  actions: [
    { id: "hold", label: "Hold the release", variant: "secondary" },
    { id: "evening", label: "Tomorrow evening", variant: "secondary" },
    { id: "morning", label: "Tomorrow morning", variant: "primary", default: true },
  ],
};
const DEPLOY: Card = {
  id: "card-docs-deploy",
  title: "Deploy the docs site",
  author: "firstmate",
  meta: "firstmate",
  status: "ready",
  priority: 10,
  createdAt: 1_797_000_060_000,
  body: "<p>The docs site build passed. Deploy it now or after the release.</p>",
  actions: [
    { id: "later", label: "After the release", variant: "secondary" },
    { id: "deploy", label: "Deploy now", variant: "primary", default: true },
  ],
};

let launched: LaunchedApp | undefined;
test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

/**
 * The line Settings shows (`[data-inbox-line]`) run by `/bin/sh` as a
 * program's MCP client runs it; the line names the scratch data folder, so
 * the command reaches the launched app and never the runner's real folder.
 */
function run(line: string, args: string[]): Promise<string> {
  const path = (process.env.PATH ?? "")
    .split(":")
    .filter((entry) => !entry.includes("Infinitary"))
    .join(":");
  return new Promise((done, fail) => {
    execFile(
      "/bin/sh",
      ["-c", `${line} ${args.join(" ")}`],
      { env: { PATH: path, HOME: process.env.HOME } },
      (error, stdout) => (error ? fail(error) : done(stdout)),
    );
  });
}

let rpcId = 0;
/** One JSON-RPC line the service sends, as `infinitary-axi mcp` passes it to `mcp-call`. */
async function rpc(line: string, method: string, params: object): Promise<Record<string, unknown>> {
  rpcId += 1;
  const sent = JSON.stringify({ jsonrpc: "2.0", id: rpcId, method, params });
  return JSON.parse(await run(line, ["mcp-call", SERVICE, `'${sent}'`]));
}

/** A tool's answer, as the service reads it. */
async function tool(line: string, name: string, args: object): Promise<unknown> {
  const out = await rpc(line, "tools/call", { name, arguments: args });
  const result = out.result as { isError?: boolean; content: { text: string }[] };
  expect(result.isError, result.content[0]?.text).toBeFalsy();
  return JSON.parse(result.content[0]?.text ?? "null");
}

/** Links the command, connects the service and allows what it asked; returns the line a program runs. */
async function connect(app: ElectronApplication, page: Page, linkDir: string): Promise<string> {
  // Link the command the way Settings does: the inbox's own link button.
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

  // The service's first call raises its connect card; the captain allows what it asked.
  await rpc(line, "tools/list", {});
  const asked = m.settingsConnectorCardTitle({ service: SERVICE });
  await showCard(page, asked);
  await expect(shownCardFrame(page).getByText(m.settingsConnectorAbilityScreens())).toBeVisible();
  const allow = shownEntry(page).getByRole("button", {
    name: m.settingsConnectorCardAllow(),
    exact: true,
  });
  await pressKey(allow, "Enter");
  await expectNoCard(page, asked);
  return line;
}

type ScreenRow = {
  screen: string;
  kind: string;
  visible: boolean;
  card: { id: string; version: string; actions: { id: string; label: string }[] } | null;
  view?: CardView | null;
};

test("a program reads the window's front card, brings another to the front and its press is drawn", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-connector-screens-");
  const db = openDatabase(userDataDir);
  try {
    const store = new CardStore(db);
    store.upsert(RELEASE);
    store.upsert(DEPLOY);
  } finally {
    db.close();
  }
  const linkDir = scratchDir("infinitary-connector-screens-link-");
  launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    env: { INFINITARY_INBOX_LINK_DIR: linkDir },
  });
  const { app, page } = launched;
  await expect(shownCard(page, RELEASE.title).or(shownCard(page, DEPLOY.title))).toBeVisible();

  const line = await connect(app, page, linkDir);
  const listed = await rpc(line, "tools/list", {});
  const names = (listed.result as { tools: { name: string }[] }).tools.map((one) => one.name);
  expect(names).toEqual(expect.arrayContaining(["screens", "show_card"]));

  // The captain brings the docs decision to the front; the service reads it there.
  await showCard(page, DEPLOY.title);
  const read = (await tool(line, "screens", {})) as { screens: ScreenRow[] };
  expect(read.screens).toHaveLength(1);
  const front = read.screens[0] as ScreenRow;
  expect(front).toMatchObject({ kind: "window", visible: true });
  expect(front.card?.id).toBe(DEPLOY.id);
  // A decision with no way to say no gets the app's own Decline.
  expect(front.card?.actions.map((one) => one.label)).toEqual([
    "After the release",
    "Deploy now",
    "Decline",
  ]);

  // The service brings the release decision to the front of that window.
  const shown = (await tool(line, "show_card", { screen: front.screen, card: RELEASE.id })) as {
    shown: string;
  };
  expect(shown.shown).toBe("yes");
  await expect(shownCard(page, RELEASE.title)).toBeVisible();
  const again = (await tool(line, "screens", {})) as { screens: ScreenRow[] };
  const release = again.screens[0]?.card;
  expect(release?.id).toBe(RELEASE.id);

  // Its press is drawn on the window's button, and the card leaves after it.
  const pressing = tool(line, "choose", {
    card: RELEASE.id,
    version: release?.version,
    button: "morning",
  });
  const pressed = shownEntry(page).locator("[data-program-press]");
  await expect(pressed).toContainText("Tomorrow morning");
  await expect(shownEntry(page).getByRole("button", { name: "Hold the release" })).toBeDisabled();
  await pressing;
  await expectNoCard(page, RELEASE.title);

  // Review of this change: every window here reaches the first mate over one connection, so a
  // window that goes must say its goodbye. A page loaded again under a new screen id goes as a
  // closed window does and comes back as the window opened after it: only the new one is listed.
  const gone = ((await tool(line, "screens", {})) as { screens: ScreenRow[] }).screens[0]?.screen;
  expect(gone).toBeTruthy();
  await page.evaluate(() => sessionStorage.removeItem("infinitary.screenId"));
  await page.reload();
  await expect(shownCard(page, DEPLOY.title)).toBeVisible();
  await expect
    .poll(
      async () =>
        ((await tool(line, "screens", {})) as { screens: ScreenRow[] }).screens.map(
          (row) => row.screen === gone,
        ),
      { timeout: 15_000 },
    )
    .toEqual([false]);
});

const CHART_ID = "card-harbour-chart";
const CHART_TASK = "harbour-task";

/**
 * The ask: "is it maximized? Is it not maximized? ... are you 50% down the
 * card? Are you looking at the card and have a image maximized? All that
 * information should be in there", and "the ability to like control the
 * position of the card on the screen".
 */
test("a program reads and sets how the window views its card, until the person turns that off", async () => {
  test.setTimeout(240_000);
  const userDataDir = scratchDir("infinitary-connector-views-");
  const db = openDatabase(userDataDir);
  try {
    const store = new CardStore(db);
    store.upsert({
      ...harbourChart(seedCardMediaDirectory(userDataDir, CHART_TASK), CHART_TASK),
      id: CHART_ID,
      author: "firstmate",
      meta: "firstmate",
      status: "ready",
      priority: 20,
      createdAt: 1_797_000_000_000,
    });
    store.upsert(DEPLOY);
  } finally {
    db.close();
  }
  const linkDir = scratchDir("infinitary-connector-views-link-");
  const env = { INFINITARY_INBOX_LINK_DIR: linkDir };
  launched = await launchApp({ userDataDir, withMockProvider: true, env });
  let { app, page } = launched;
  const line = await connect(app, page, linkDir);
  const CHART = "Read the harbour chart";
  const entry = () => shownEntry(page);
  const body = () => entry().locator("[data-card-body]");
  const opened = () => page.getByRole("dialog", { name: `Pictures from ${CHART}` });
  const row = async () => {
    const read = (await tool(line, "screens", {})) as { screens: ScreenRow[] };
    expect(read.screens).toHaveLength(1);
    return read.screens[0] as ScreenRow;
  };
  const view = async () => {
    const { card, view: now } = await row();
    return { card: card?.id ?? null, view: now };
  };
  /** How far down the window itself stands, read off its scroller: 0 at the top, 1 at the end. */
  const stands = () =>
    body().evaluate((at) => at.scrollTop / Math.max(1, at.scrollHeight - at.clientHeight));
  const show = (args: object) =>
    row().then(({ screen }) => tool(line, "show_card", { screen, ...args }));

  // The person reads the card, and the program reads each move.
  await showCard(page, CHART);
  await expect
    .poll(view)
    .toEqual({ card: CHART_ID, view: { maximized: false, scroll: 0, open: null } });
  await body().hover();
  const halfway = await body().evaluate((at) => (at.scrollHeight - at.clientHeight) / 2);
  await page.mouse.wheel(0, halfway);
  await expect.poll(stands).toBeCloseTo(0.5, 2);
  await expect
    .poll(view)
    .toEqual({ card: CHART_ID, view: { maximized: false, scroll: 0.5, open: null } });
  await pressKey(entry().locator('[data-card-size-toggle="maximize"]'), "Enter");
  await expect.poll(async () => (await view()).view?.maximized).toBe(true);
  await pressKey(entry().locator('[data-card-size-toggle="restore"]'), "Enter");
  await expect.poll(async () => (await view()).view?.maximized).toBe(false);

  const second = shownCardFrame(page).getByAltText(harbourPicture(2));
  await second.scrollIntoViewIfNeeded();
  await clickInBody(second);
  await expect(opened()).toBeVisible();
  const open = async () => (await view()).view?.open;
  await expect.poll(open).toEqual({ kind: "picture", number: 2, of: 3 });
  await page.keyboard.press("ArrowRight");
  await expect.poll(open).toEqual({ kind: "picture", number: 3, of: 3 });
  await page.keyboard.press("Escape");
  await expect(opened()).toHaveCount(0);
  await expect.poll(open).toBeNull();

  // A card that fits whole has no place to say.
  await showCard(page, DEPLOY.title);
  await expect
    .poll(view)
    .toEqual({ card: DEPLOY.id, view: { maximized: false, scroll: null, open: null } });

  // The program guides the window: another card to its front, maximized, halfway down, its second picture open.
  const guided = { maximized: true, scroll: 0.5, open: { kind: "picture", number: 2, of: 3 } };
  expect(await show({ card: CHART_ID, maximized: true, scroll: 0.5, picture: 2 })).toMatchObject({
    card: CHART_ID,
    shown: "yes",
    view: guided,
  });
  await expect(shownCard(page, CHART)).toBeVisible();
  await expect(page.locator("[data-card-layer][data-card-maximized]")).toBeVisible();
  expect(await stands()).toBeCloseTo(0.5, 1);
  await expect(opened().locator("[data-picture-caption]")).toContainText(harbourPicture(2));
  // The person can mark a note on it, as on one they opened.
  const pointAt = m.cardNotePointAt();
  await expect(opened().getByRole("button", { name: pointAt, exact: true })).toBeVisible();
  await atRest(opened());
  // The fade's last frame is drawn after its end is told.
  await page.evaluate(
    () => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))),
  );
  await windowShot(page, test.info().outputPath("window-guided.png"));
  // One ask alone leaves the rest, and a number the card does not have opens nothing.
  expect(await show({ card: CHART_ID, picture: 3 })).toMatchObject({
    shown: "yes",
    view: { ...guided, open: { kind: "picture", number: 3, of: 3 } },
  });
  await expect(opened().locator("[data-picture-caption]")).toContainText(harbourPicture(3));
  expect(await show({ card: CHART_ID, picture: null })).toMatchObject({
    shown: "yes",
    view: { ...guided, open: null },
  });
  await expect(opened()).toHaveCount(0);
  expect(await show({ card: CHART_ID, picture: 9 })).toMatchObject({
    shown: "not yet",
    view: { ...guided, open: null },
  });
  expect(await show({ card: CHART_ID, scroll: 1, maximized: false })).toMatchObject({
    shown: "yes",
    view: { maximized: false, scroll: 1, open: null },
  });
  await expect(page.locator("[data-card-layer][data-card-maximized]")).toHaveCount(0);
  expect(await stands()).toBeCloseTo(1, 1);

  // The person's switch over it all starts on; off, both tools say where it is.
  const screensSwitch = () =>
    settingsSection(page, "integrations").getByRole("switch", {
      name: m.settingsConnectorScreens(),
    });
  const refusal = async (name: string, args: object) => {
    const out = await rpc(line, "tools/call", { name, arguments: args });
    const result = out.result as { isError?: boolean; content: { text: string }[] };
    expect(result.isError).toBe(true);
    return result.content[0]?.text ?? "";
  };
  const { screen } = await row();
  await runFromSearch(app, page, "settings.integrations");
  await expect(screensSwitch()).toBeChecked();
  await focusOn(screensSwitch());
  await pressKey(screensSwitch(), "Space");
  await expect(screensSwitch()).not.toBeChecked();
  const off = `${m.settingsConnectorScreens()} is off`;
  expect(await refusal("screens", {})).toContain(off);
  expect(await refusal("show_card", { screen, card: CHART_ID })).toContain(off);
  await pressKey(screensSwitch(), "Space");
  await expect(screensSwitch()).toBeChecked();
  // Review of this change: asked while the window shows Settings, the card comes back with its place and its picture,
  // which wait for the body to be drawn.
  expect((await row()).card).toBeNull();
  expect(await show({ card: CHART_ID, scroll: 0.5, picture: 2 })).toMatchObject({
    card: CHART_ID,
    shown: "yes",
    view: { maximized: false, scroll: 0.5, open: { kind: "picture", number: 2, of: 3 } },
  });
  await expect(opened().locator("[data-picture-caption]")).toContainText(harbourPicture(2));
  expect(await show({ card: CHART_ID, picture: null })).toMatchObject({ shown: "yes" });
  await runFromSearch(app, page, "settings.integrations");
  await focusOn(screensSwitch());
  await pressKey(screensSwitch(), "Space");
  await expect(screensSwitch()).not.toBeChecked();

  // Turned off, it stays off when Infinitary starts again.
  await launched.close();
  launched = await launchApp({ userDataDir, withMockProvider: true, env });
  ({ app, page } = launched);
  await runFromSearch(app, page, "settings.integrations");
  await expect(screensSwitch()).not.toBeChecked();
  expect(await refusal("screens", {})).toContain(off);
});
