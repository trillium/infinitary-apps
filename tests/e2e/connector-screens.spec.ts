import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { INFINITARY_COMMAND } from "../../src/core/integrations";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import type { Card } from "../../src/shared/cards";
import * as m from "../../src/shared/i18n/messages.generated";
import { INBOX_WORDS } from "../../src/shared/integrations";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { settingsSection } from "./settings";
import { expectNoCard, showCard, shownCard, shownCardFrame, shownEntry } from "./stack";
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
 * - Also walked: the connect card lists the screens ability.
 * - Not walked here: a phone's screen (the phone journey's Screens part), and
 *   the refusals and the ability's gate (src/core/connector/connectorScreens.test.ts).
 * - Data: two seeded decisions, each with its own buttons.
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

type ScreenRow = {
  screen: string;
  kind: string;
  visible: boolean;
  card: { id: string; version: string; actions: { id: string; label: string }[] } | null;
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
