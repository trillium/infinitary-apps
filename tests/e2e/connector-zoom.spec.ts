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
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { readInMain } from "./mainProcess";
import { settingsSection } from "./settings";
import { expectNoCard, showCard, shownCard, shownEntry } from "./stack";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * FORK-867: the captain asked to "trigger a zoom in the UI. For the MCP tool.
 * For the cards as well. Such that I can tell an agent that the text needs
 * to be bigger" (docs/screens.md, "Zoom"). The first mate on one app and its
 * window on a second, joined as Settings, Devices joins them; a program
 * connected through the command calls `zoom` from a shell as an MCP client
 * would.
 *
 * - Promised result: `zoom` names each window's Size; a step larger, a
 *   percent and back to 100 on the second computer zoom only that window, and
 *   its own Size says so; a percent on the first mate's own computer zooms
 *   only its own; Let programs zoom your windows, turned off in Settings,
 *   refuses the next zoom and the size keys' window command in words and
 *   zooms nothing, and on again zooms with no restart; a window that has
 *   closed is refused at once in words.
 * - Not walked here: that the whole window and its cards follow Size
 *   (`window-size.spec.ts`), and the refusals of a phone, a computer that
 *   only runs work and an unknown name (src/core/connector/connectorZoom.test.ts).
 * - Data: one seeded decision, so each window shows a card.
 * - Completion signal: the tool's answers read from the shell, and each
 *   window's zoom factor read from its main process.
 * - Platform prerequisites: `/bin/sh`; the hermetic launcher only.
 * - Shared resources: none; the link goes into a scratch folder through
 *   `INFINITARY_INBOX_LINK_DIR`, never the real `/usr/local/bin`.
 */

const SERVICE = "kiosk";
const PRO = "MacBook Pro";
const AIR = "MacBook Air";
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
    { id: "evening", label: "Tomorrow evening", variant: "secondary" },
    { id: "morning", label: "Tomorrow morning", variant: "primary", default: true },
  ],
};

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

/** What a tool answered: its value, or its refusal's words. */
async function tool(line: string, name: string, args: object): Promise<Record<string, unknown>> {
  const out = await rpc(line, "tools/call", { name, arguments: args });
  const result = out.result as { isError?: boolean; content: { text: string }[] };
  const text = result.content[0]?.text ?? "";
  return result.isError ? { refused: text } : JSON.parse(text);
}

/** The zoom factor of the window that shows `page`, as its main process holds it. */
function zoomOf(app: ElectronApplication, page: Page): Promise<number> {
  return readInMain(async () =>
    (await app.browserWindow(page)).evaluate((shown) => shown.webContents.getZoomFactor()),
  );
}

const zoom = (line: string, args: object) => tool(line, "zoom", args);

let launched: LaunchedApp[] = [];
test.afterEach(async () => {
  for (const one of launched.reverse()) await one.close();
  launched = [];
});

test("a program zooms the window on the computer it names, until Settings turns that off", async () => {
  test.setTimeout(240_000);
  const userDataDir = scratchDir("infinitary-connector-zoom-home-");
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert(RELEASE);
  } finally {
    db.close();
  }
  const linkDir = scratchDir("infinitary-connector-zoom-link-");
  const pro = await launchApp({
    userDataDir,
    withMockProvider: true,
    env: { INFINITARY_DEVICE_NAME: PRO, INFINITARY_INBOX_LINK_DIR: linkDir },
  });
  launched.push(pro);
  await expect(shownCard(pro.page, RELEASE.title)).toBeVisible();

  // Link the command the way Settings does, and allow the service on its connect card.
  await runFromSearch(pro.app, pro.page, "settings.integrations");
  const integrations = settingsSection(pro.page, "integrations");
  const toggle = integrations.getByRole("switch", { name: INBOX_WORDS.toggle });
  await focusOn(toggle);
  await pressKey(toggle, "Space");
  const link = integrations.getByRole("button", { name: INBOX_WORDS.link });
  await focusOn(link);
  await pressKey(link, "Enter");
  await expect.poll(() => existsSync(join(linkDir, INFINITARY_COMMAND))).toBe(true);
  const line = (await integrations.locator("[data-inbox-line]").textContent()) ?? "";
  await pro.page.keyboard.press("Escape");
  await rpc(line, "tools/list", {});
  const connect = m.settingsConnectorCardTitle({ service: SERVICE });
  await showCard(pro.page, connect);
  await pressKey(
    shownEntry(pro.page).getByRole("button", { name: m.settingsConnectorCardAllow(), exact: true }),
    "Enter",
  );
  await expectNoCard(pro.page, connect);
  const listed = await rpc(line, "tools/list", {});
  const names = (listed.result as { tools: { name: string }[] }).tools.map((one) => one.name);
  expect(names).toContain("zoom");

  // The first mate's window on a second computer, joined as Settings, Devices joins it.
  const air = await launchApp({
    userDataDir: scratchDir("infinitary-connector-zoom-window-"),
    env: { INFINITARY_DEVICE_NAME: AIR },
  });
  launched.push(air);
  const invite = await pro.page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));
  await air.page.evaluate((joining) => {
    void window.infinitary.devices.join(joining);
  }, invite.link);
  // Joining starts the window over, which takes longer than one look.
  await expect(air.page.locator("[data-remote-control]")).toHaveAttribute(
    "data-remote-control",
    "in-reach",
    { timeout: 30_000 },
  );
  await expect(shownCard(air.page, RELEASE.title)).toBeVisible();

  expect(await zoom(line, { machine: AIR })).toEqual({
    machine: AIR,
    zoom: 100,
    zooms: [80, 90, 100, 110, 125, 150],
  });
  expect(await zoom(line, { machine: "macbook air", zoom: "larger" })).toEqual({
    machine: AIR,
    zoom: 110,
    was: 100,
  });
  await expect.poll(() => zoomOf(air.app, air.page)).toBe(1.1);
  expect(await zoomOf(pro.app, pro.page)).toBe(1);
  expect(await zoom(line, { machine: AIR, zoom: 150 })).toEqual({
    machine: AIR,
    zoom: 150,
    was: 110,
  });
  await expect.poll(() => zoomOf(air.app, air.page)).toBe(1.5);
  // The window's own Size, as its Settings, Appearance picker shows it.
  await runFromSearch(air.app, air.page, "settings.open");
  const appearance = air.page.getByRole("tab", { name: "Appearance", exact: true });
  await focusOn(appearance);
  await pressKey(appearance, "Enter");
  await expect(air.page.getByRole("radio", { name: "150%", exact: true })).toBeChecked();
  await air.page.keyboard.press("Escape");
  expect(await zoom(line, { machine: AIR, zoom: "reset" })).toEqual({
    machine: AIR,
    zoom: 100,
    was: 150,
  });
  await expect.poll(() => zoomOf(air.app, air.page)).toBe(1);

  expect(await zoom(line, { machine: PRO, zoom: 125 })).toEqual({
    machine: PRO,
    zoom: 125,
    was: 100,
  });
  await expect.poll(() => zoomOf(pro.app, pro.page)).toBe(1.25);
  expect(await zoomOf(air.app, air.page)).toBe(1);

  // The person turns Let programs zoom your windows off; the next zoom is refused and zooms nothing.
  await runFromSearch(pro.app, pro.page, "settings.integrations");
  const off = settingsSection(pro.page, "integrations").getByRole("switch", {
    name: m.settingsConnectorZoom(),
  });
  await expect(off).toBeChecked();
  await focusOn(off);
  await pressKey(off, "Space");
  await expect(off).not.toBeChecked();
  const refused = await zoom(line, { machine: AIR, zoom: 150 });
  expect(refused.refused).toContain(m.settingsConnectorZoom());
  // The size keys' window command is the same zoom, so the switch refuses it too.
  expect(await tool(line, "window_run", { command: "size.larger", screen: AIR })).toEqual(refused);
  expect(await zoomOf(air.app, air.page)).toBe(1);

  // On again, the next zoom works with no restart.
  await pressKey(off, "Space");
  await expect(off).toBeChecked();
  expect(await zoom(line, { machine: AIR, zoom: "larger" })).toEqual({
    machine: AIR,
    zoom: 110,
    was: 100,
  });
  await expect.poll(() => zoomOf(air.app, air.page)).toBe(1.1);

  // A window that has closed is refused at once, well inside the window ask's thirty seconds.
  await air.close();
  launched = launched.filter((one) => one !== air);
  await expect
    .poll(async () => {
      const devices = await pro.page.evaluate(() => window.infinitary.devices.list());
      return devices.find((one) => one.name === AIR)?.inReach === true;
    })
    .toBe(false);
  const started = Date.now();
  expect(await zoom(line, { machine: AIR })).toEqual({
    refused: `Infinitary's window on ${AIR} is not connected now, or is from before it could be asked this. Open it there, then ask again.`,
  });
  expect(Date.now() - started).toBeLessThan(10_000);
});
