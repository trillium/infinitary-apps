import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { ADMIN_ACT_NAMES } from "../../src/core/connector/fork_adminActs";
import { INFINITARY_COMMAND } from "../../src/core/integrations";
import { CONNECTOR_ABILITIES, CONSENT_KINDS } from "../../src/shared/connector";
import { ADMIN_ASK_CARD_PREFIX } from "../../src/shared/fork_adminAsk";
import { MOVE_WORDS } from "../../src/shared/fork_screenMoves";
import * as m from "../../src/shared/i18n/messages.generated";
import { INBOX_WORDS } from "../../src/shared/integrations";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { settingsSection } from "./settings";
import { expectNoCard, showCard, shownCardFrame, shownEntry } from "./stack";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * The captain: "the AI agent has full configuration access, if there are
 * instances that require my consent that is fine, but I shouldn't ever be
 * told an agent cannot change X or Y because it's all just API access"
 * (docs/helper/fork_admin-controls.md). A program holding admin controls
 * calls `app_change` from a shell as an MCP client would.
 *
 * - Promised result: a change that needs consent changes nothing when the
 *   program asks; the app puts its own card in the window, the program's
 *   `choose` on that card's Allow is refused, and only the press in the
 *   window turns the voice service on at the address asked. Not now on a
 *   second ask changes nothing, and the program reads both endings.
 * - Promised result: a change that needs no consent, the keyboard preset,
 *   is saved by the window's own program at once with no card, and the
 *   window's keymap holds it.
 * - Not walked here: each act's value and channel, the limit on waiting
 *   asks, a restart between the ask and the press, and that no answer
 *   carries a secret or a link's token (src/core/connector/fork_adminActs.test.ts).
 * - Data: one connected program seeded in the data folder the way the
 *   connect card leaves it, with `adminControls` as its file gives it.
 * - Completion signal: the tool's answers read from the shell, the voice
 *   service and keymap read through the window's own API, and the card in
 *   the window.
 * - Platform prerequisites: `/bin/sh`; the hermetic launcher only.
 * - Shared resources: none; the link goes into a scratch folder through
 *   `INFINITARY_INBOX_LINK_DIR`, never the real `/usr/local/bin`, and the
 *   voice service's address is never opened, since no call starts.
 */

const SERVICE = "duet";
const ADDRESS = "ws://127.0.0.1:9/voice";
const WORDS = "send my calls to my own voice service";

let launched: LaunchedApp | undefined;
test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

/** The line Settings shows, run by `/bin/sh` as a program's MCP client runs it. */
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
/** One JSON-RPC line the program sends, as `infinitary-axi mcp` passes it to `mcp-call`. */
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

test("an admin program's change waits for the captain's own press, and a harmless one runs at once", async () => {
  test.setTimeout(240_000);
  const userDataDir = scratchDir("infinitary-admin-consent-");
  mkdirSync(join(userDataDir, "connector"), { recursive: true });
  // e2e-fixture: input -- Seed the saved connector file the way the connect card leaves it, with the admin controls only that file gives.
  writeFileSync(
    join(userDataDir, "connector", "connector.json"),
    JSON.stringify({
      version: 1,
      services: [
        {
          name: SERVICE,
          state: "connected",
          paused: false,
          abilities: [...CONNECTOR_ABILITIES],
          grants: [...CONSENT_KINDS],
          asked: { abilities: [...CONNECTOR_ABILITIES], grants: [...CONSENT_KINDS] },
          connectedAt: Date.now(),
          picks: [],
          channels: {},
          adminControls: true,
        },
      ],
    }),
  );
  const linkDir = scratchDir("infinitary-admin-consent-link-");
  launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    env: { INFINITARY_INBOX_LINK_DIR: linkDir },
  });
  const { app, page } = launched;
  const voiceService = () => page.evaluate(() => window.infinitary.voiceService.get());
  const change = (action: string, value: object, words = WORDS) =>
    tool(line, "app_change", { action, value, words });
  const askOf = (ask: unknown) => tool(line, "app_state", { ask });

  const line = await test.step("the command is linked the way Settings links it", async () => {
    await runFromSearch(app, page, "settings.integrations");
    const integrations = settingsSection(page, "integrations");
    const toggle = integrations.getByRole("switch", { name: INBOX_WORDS.toggle });
    await focusOn(toggle);
    await pressKey(toggle, "Space");
    const link = integrations.getByRole("button", { name: INBOX_WORDS.link });
    await focusOn(link);
    await pressKey(link, "Enter");
    await expect.poll(() => existsSync(join(linkDir, INFINITARY_COMMAND))).toBe(true);
    const shown = (await integrations.locator("[data-inbox-line]").textContent()) ?? "";
    await page.keyboard.press("Escape");
    return shown;
  });

  await test.step("the program is served every setting outside the catalog", async () => {
    const listed = await rpc(line, "tools/list", {});
    const names = (listed.result as { tools: { name: string }[] }).tools.map((one) => one.name);
    expect(names).toEqual(expect.arrayContaining(["app_state", "app_change", "give_secret"]));
    const { areas } = (await tool(line, "app_state", {})) as { areas: Record<string, string[]> };
    expect(Object.values(areas).flat()).toEqual(expect.arrayContaining([...ADMIN_ACT_NAMES]));
  });

  const title = m.forkAdminAskTitle({ service: SERVICE, setting: m.forkAdminActVoiceService() });

  await test.step("a change that needs consent waits for the captain's own press", async () => {
    const asked = await change("voice-service", { on: true, address: ADDRESS });
    expect(asked).toMatchObject({ action: "voice-service", asked: true, state: "waiting" });
    await showCard(page, title);
    const body = shownCardFrame(page);
    await expect(body.getByText(m.forkAdminAskIntro({ service: SERVICE }))).toBeVisible();
    await expect(body.getByText(ADDRESS)).toBeVisible();
    await expect(body.getByText(m.forkAdminAskWords({ words: WORDS }))).toBeVisible();
    expect(await voiceService()).toMatchObject({ on: false, address: "" });

    // The program's own press on the card is refused, and still nothing changes.
    const cardId = `${ADMIN_ASK_CARD_PREFIX}${asked.ask}`;
    const read = await tool(line, "card", { card: cardId });
    const pressed = await tool(line, "choose", {
      card: cardId,
      version: read.version,
      button: `allow-${asked.ask}`,
    });
    expect(pressed.refused).toBeTruthy();
    expect(await askOf(asked.ask)).toMatchObject({ state: "waiting" });
    expect(await voiceService()).toMatchObject({ on: false, address: "" });

    await pressKey(
      shownEntry(page).getByRole("button", { name: m.forkAdminAskAllow(), exact: true }),
      "Enter",
    );
    await expect.poll(async () => (await askOf(asked.ask)).state).toBe("done");
    expect(await voiceService()).toMatchObject({ on: true, address: ADDRESS });
    await expectNoCard(page, title);
  });

  await test.step("Not now changes nothing, and the program is told", async () => {
    const asked = await change("voice-service", { on: false }, "turn my voice service off");
    expect(asked).toMatchObject({ asked: true, state: "waiting" });
    await showCard(page, title);
    await pressKey(
      shownEntry(page).getByRole("button", { name: m.forkAdminAskNotNow(), exact: true }),
      "Enter",
    );
    await expect.poll(async () => (await askOf(asked.ask)).state).toBe("declined");
    expect(await voiceService()).toMatchObject({ on: true, address: ADDRESS });
    await expectNoCard(page, title);
  });

  await test.step("a change that needs no consent is saved by the window at once", async () => {
    const keys = (await tool(line, "app_state", { action: "keys" })) as {
      consent: boolean;
      current: { saved: { preset: string } };
    };
    expect(keys.consent).toBe(false);
    const preset = keys.current.saved.preset === "vim" ? "emacs" : "vim";
    const saved = await change(
      "keys",
      { keymap: { version: 2, preset, keys: {}, kept: {} } },
      `use the ${preset} keys`,
    );
    expect(saved).toMatchObject({ action: "keys", changed: true, answer: { saved: { preset } } });
    const held = await page.evaluate(() => window.infinitary.keyboard.keymap());
    expect(held.saved.preset).toBe(preset);
    await expectNoCard(
      page,
      m.forkAdminAskTitle({ service: SERVICE, setting: m.forkAdminActKeys() }),
    );
  });

  // Source: FORK-1875 part first-mate-moves: screen-show and screen-scroll are the first mate's own, never a program's app_change.
  await test.step("a program's own change cannot move a screen, and is told to use show and scroll", async () => {
    const moves = {
      "screen-show": { screen: "browser", card: "card-x" },
      "screen-scroll": { screen: "browser", edge: "top" },
    };
    for (const [action, value] of Object.entries(moves)) {
      const refused = await change(action, value);
      expect(refused.refused, action).toContain(MOVE_WORDS.useTools);
    }
  });
});
