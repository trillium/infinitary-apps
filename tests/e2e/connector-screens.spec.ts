import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type ElectronApplication, expect, test } from "@playwright/test";
import { INFINITARY_COMMAND } from "../../src/core/integrations";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import type { Card } from "../../src/shared/cards";
import * as m from "../../src/shared/i18n/messages.generated";
import { INBOX_WORDS } from "../../src/shared/integrations";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, type LaunchOptions, launchApp } from "./launch";
import { seedProject } from "./projectSeed";
import { settingsSection } from "./settings";
import {
  expectNoCard,
  showCard,
  shownCard,
  shownCardFrame,
  shownEntry,
  stageAtRest,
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
 * - Promised result (FORK-861, "take a screenshot of the card that's
 *   presently being viewed ... the application running on the MacBook"):
 *   `screenshot` answers a picture of the named window as it is drawn at the
 *   call, the home's own window and a second app's that controls the home,
 *   standing in for the MacBook, and sends the same picture with words to
 *   the first mate.
 * - Also walked: the connect card lists the screens ability; `task_button`
 *   `fast_path` and `leave_fast_path` write and restore a task's priority
 *   (FORK-1269, docs/connector.md).
 * - Not walked here: a phone's screen (the phone journey's Screens part), and
 *   the refusals and the ability's gate (src/core/connector/connectorScreens.test.ts,
 *   src/core/devices/screenPictures.test.ts).
 * - Data: two seeded decisions, each with its own buttons and a block of its
 *   own colour at the top of its body, which tells the pictures apart.
 * - Completion signal: the tools' answers read from the shell, the stage,
 *   and each picture's pixels read by Electron's own image decoder. A card
 *   counts as visible from its crossfade's first frame and `screenshot`
 *   answers the frame drawn at the call, so a picture whose pixels are read
 *   is taken after `stageAtRest`.
 * - Platform prerequisites: `/bin/sh`; the hermetic launcher only.
 * - Shared resources: none; the link goes into a scratch folder through
 *   `INFINITARY_INBOX_LINK_DIR`, never the real `/usr/local/bin`.
 */

const SERVICE = "kiosk";
/** Each card's marker block, a colour no part of the app's own look draws. */
const RELEASE_MARKER = [200, 30, 160] as const;
const DEPLOY_MARKER = [140, 200, 20] as const;
const marker = ([red, green, blue]: readonly number[]) =>
  `<svg viewBox="0 0 750 120" width="100%" aria-label="Marker"><rect width="750" height="120" fill="rgb(${red},${green},${blue})"/></svg>`;
const RELEASE: Card = {
  id: "card-release-window",
  title: "Choose the release window",
  author: "firstmate",
  meta: "firstmate",
  status: "ready",
  priority: 20,
  createdAt: 1_797_000_000_000,
  body: `${marker(RELEASE_MARKER)}<p>Choose when to publish the release. The support team can cover either window.</p>`,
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
  body: `${marker(DEPLOY_MARKER)}<p>The docs site build passed. Deploy it now or after the release.</p>`,
  actions: [
    { id: "later", label: "After the release", variant: "secondary" },
    { id: "deploy", label: "Deploy now", variant: "primary", default: true },
  ],
};

let opened: LaunchedApp[] = [];
test.afterEach(async () => {
  for (const app of opened.reverse()) await app.close();
  opened = [];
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

type Picture = { data: string; mimeType: string };

/** `screenshot`'s answer, as the service reads it: its row as JSON and the picture beside it. */
async function screenshot(
  line: string,
  args: object,
): Promise<{ row: Record<string, unknown>; picture: Picture }> {
  const out = await rpc(line, "tools/call", { name: "screenshot", arguments: args });
  const result = out.result as {
    isError?: boolean;
    content: ({ type: "text"; text: string } | ({ type: "image" } & Picture))[];
  };
  const [text, image, ...rest] = result.content;
  expect(result.isError, text?.type === "text" ? text.text : "").toBeFalsy();
  expect(rest).toEqual([]);
  if (text?.type !== "text" || image?.type !== "image")
    throw new Error("screenshot answered no picture");
  return { row: JSON.parse(text.text), picture: { data: image.data, mimeType: image.mimeType } };
}

/**
 * How many of a picture's pixels are each card's marker colour, and its
 * size, read by Electron's own decoder in the app's main process. Electron
 * hands its pixels over in Skia's order, blue, green, red, then alpha.
 */
async function markerPixels(
  app: ElectronApplication,
  picture: Picture,
): Promise<{ release: number; deploy: number; width: number; height: number }> {
  return app.evaluate(
    ({ nativeImage }, { data, markers }) => {
      const image = nativeImage.createFromBuffer(Buffer.from(data, "base64"));
      const pixels = image.toBitmap();
      const counts = markers.map(() => 0);
      for (let at = 0; at + 3 < pixels.length; at += 4) {
        const seen = [pixels[at + 2] ?? 0, pixels[at + 1] ?? 0, pixels[at] ?? 0];
        markers.forEach((colour, index) => {
          if (colour.every((value, channel) => Math.abs(value - (seen[channel] ?? 0)) <= 24))
            counts[index] = (counts[index] ?? 0) + 1;
        });
      }
      return { release: counts[0] ?? 0, deploy: counts[1] ?? 0, ...image.getSize() };
    },
    { data: picture.data, markers: [[...RELEASE_MARKER], [...DEPLOY_MARKER]] },
  );
}

/** The picture kept with the run's evidence, so a person can look at what the program saw. */
function keep(picture: Picture, name: string): void {
  const path = test.info().outputPath("evidence", name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, Buffer.from(picture.data, "base64"));
}

/** The share of a picture's pixels a marker covers. */
const share = (count: number, size: { width: number; height: number }) =>
  count / (size.width * size.height);

type ScreenRow = {
  screen: string;
  kind: string;
  visible: boolean;
  card: { id: string; version: string; actions: { id: string; label: string }[] } | null;
};

/**
 * A home with both decisions, its command linked the way Settings does and
 * the service allowed on its connect card; answers the command line a
 * program runs.
 */
async function connectedHome(
  options: Pick<LaunchOptions, "env"> & { withTask?: boolean } = {},
): Promise<{ home: LaunchedApp; line: string }> {
  const userDataDir = scratchDir("infinitary-connector-screens-");
  const db = openDatabase(userDataDir);
  try {
    const store = new CardStore(db);
    store.upsert(RELEASE);
    store.upsert(DEPLOY);
    if (options.withTask) {
      // FORK-1269: one open task for `task_button` to put on the fast path.
      const now = Date.now();
      seedProject(db, {
        id: "repo-fast",
        path: join(userDataDir, "fast"),
        name: "fast",
        setupKind: "clone",
        origin: null,
        runsOn: null,
        delivery: "direct-pr",
        addedAt: now,
        key: "FAST",
      });
      seedTask(new TaskService({ db, strict: true, now: () => now }), {
        repoId: "repo-fast",
        id: "queued-run",
        title: "Build the iPhone contacts sync",
        status: "queued",
        startPolicy: "on-request",
      });
    }
  } finally {
    db.close();
  }
  const linkDir = scratchDir("infinitary-connector-screens-link-");
  const home = await launchApp({
    userDataDir,
    withMockProvider: true,
    env: { ...options.env, INFINITARY_INBOX_LINK_DIR: linkDir },
  });
  opened.push(home);
  const { app, page } = home;
  await expect(shownCard(page, RELEASE.title).or(shownCard(page, DEPLOY.title))).toBeVisible();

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
  const connect = m.settingsConnectorCardTitle({ service: SERVICE });
  await showCard(page, connect);
  await expect(shownCardFrame(page).getByText(m.settingsConnectorAbilityScreens())).toBeVisible();
  const allow = shownEntry(page).getByRole("button", {
    name: m.settingsConnectorCardAllow(),
    exact: true,
  });
  await pressKey(allow, "Enter");
  await expectNoCard(page, connect);
  const listed = await rpc(line, "tools/list", {});
  const names = (listed.result as { tools: { name: string }[] }).tools.map((one) => one.name);
  expect(names).toEqual(expect.arrayContaining(["screens", "show_card", "screenshot"]));
  return { home, line };
}

test("a program reads the window's front card, brings another to the front and its press is drawn", async () => {
  test.setTimeout(180_000);
  const { home, line } = await connectedHome();
  const { page } = home;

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

test("a program takes a picture of the window as it is drawn now and sends it to the first mate with its words", async () => {
  test.setTimeout(180_000);
  const { home, line } = await connectedHome({
    env: { INFINITARY_DEVICE_NAME: "Office Mac mini" },
  });
  const { app, page, mockProvider } = home;

  await showCard(page, RELEASE.title);
  const [front] = ((await tool(line, "screens", {})) as { screens: ScreenRow[] }).screens;
  expect(front?.card?.id).toBe(RELEASE.id);
  const screen = front?.screen as string;

  await test.step("the picture holds the release card drawn in front, and not the docs card", async () => {
    await stageAtRest(page);
    const taken = await screenshot(line, { screen });
    keep(taken.picture, "home-release.png");
    expect(taken.row).toMatchObject({
      screen,
      on: "Office Mac mini",
      kind: "window",
      card: { id: RELEASE.id, title: RELEASE.title },
      picture: { mime_type: taken.picture.mimeType },
    });
    const read = await markerPixels(app, taken.picture);
    expect(taken.row.picture).toMatchObject({ width: read.width, height: read.height });
    expect(share(read.release, read)).toBeGreaterThan(0.01);
    expect(read.deploy).toBe(0);
  });

  await test.step("after show_card brings the docs card forward, the next picture holds it and not the release card", async () => {
    await tool(line, "show_card", { screen, card: DEPLOY.id });
    await expect(shownCard(page, DEPLOY.title)).toBeVisible();
    await stageAtRest(page);
    const taken = await screenshot(line, { screen });
    keep(taken.picture, "home-deploy.png");
    expect(taken.row).toMatchObject({ card: { id: DEPLOY.id } });
    const read = await markerPixels(app, taken.picture);
    expect(share(read.deploy, read)).toBeGreaterThan(0.01);
    expect(read.release).toBe(0);
  });

  await test.step("with words, the same picture goes to the first mate, named by the computer", async () => {
    const before = mockProvider?.requestBodies().length ?? 0;
    const taken = await screenshot(line, {
      screen: "office mac mini",
      words: "What does the docs card on my screen ask me to decide?",
      wait_seconds: 40,
    });
    expect(taken.row).toMatchObject({ screen, card: { id: DEPLOY.id } });
    expect(taken.row.sent).toMatchObject({ sent: "yes", message: expect.any(String) });
    await expect
      .poll(() =>
        (mockProvider?.requestBodies() ?? [])
          .slice(before)
          .some((body) => body.includes(taken.picture.data)),
      )
      .toBe(true);
  });
});

test("a program takes a picture of the window on a Mac that controls this first mate", async () => {
  test.setTimeout(240_000);
  const { home, line } = await connectedHome({
    env: { INFINITARY_DEVICE_NAME: "Office Mac mini" },
  });
  const invite = await home.page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));
  const macbook = await launchApp({ env: { INFINITARY_DEVICE_NAME: "MacBook Pro" } });
  opened.push(macbook);
  // Joining starts the window over, so its answer may never return to this page.
  await macbook.page.evaluate((link) => {
    void window.infinitary.devices.join(link);
  }, invite.link);
  await expect(macbook.page.locator("[data-remote-control]")).toHaveAttribute(
    "data-remote-control",
    "in-reach",
  );

  // Each window shows a different card in front, so a picture of the wrong one shows.
  await showCard(home.page, RELEASE.title);
  await showCard(macbook.page, DEPLOY.title);
  await expect
    .poll(async () =>
      ((await tool(line, "screens", {})) as { screens: (ScreenRow & { on: string })[] }).screens
        .map((row) => `${row.on}: ${row.card?.id}`)
        .sort(),
    )
    .toEqual([`MacBook Pro: ${DEPLOY.id}`, `Office Mac mini: ${RELEASE.id}`]);

  await stageAtRest(macbook.page);
  const taken = await screenshot(line, { screen: "MacBook Pro" });
  keep(taken.picture, "macbook-deploy.png");
  expect(taken.row).toMatchObject({ on: "MacBook Pro", kind: "window", card: { id: DEPLOY.id } });
  const read = await markerPixels(home.app, taken.picture);
  expect(share(read.deploy, read)).toBeGreaterThan(0.01);
  expect(read.release).toBe(0);
  // The picture is that window's whole page: its shape is the window's own.
  const [width, height] = await macbook.app.evaluate(
    ({ BrowserWindow }) =>
      (
        BrowserWindow.getAllWindows().find((one) => one.isVisible()) ??
        BrowserWindow.getAllWindows()[0]
      )?.getContentSize() ?? [0, 0],
  );
  expect(read.width / read.height).toBeCloseTo((width ?? 0) / (height ?? 1), 1);
});

test("a program with the run ability puts a task on the fast path and takes it off", async () => {
  test.setTimeout(180_000);
  const { home, line } = await connectedHome({ withTask: true });
  const { page } = home;
  const priority = () =>
    page.evaluate(async () => (await window.infinitary.tasks.detail("queued-run")).priority);
  const before = await priority();
  expect(before).not.toBe(0);

  await tool(line, "task_button", { key: "FAST-1", button: "fast_path" });
  await expect.poll(priority).toBe(0);

  await tool(line, "task_button", { key: "FAST-1", button: "leave_fast_path" });
  await expect.poll(priority).toBe(before);
});
