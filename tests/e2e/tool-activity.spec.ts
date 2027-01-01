import { execFile } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { INBOX_WORDS } from "@shared/integrations";
import { TOOL_ACTIVITY_PORT } from "@shared/toolActivity";
import { FIRST_MATE_CALLER, PERSON_CALLER } from "../../src/core/toolActivity/toolActivity";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { leaveConversation } from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { SPAWN_PROMPT_MARKER } from "./mockProvider";
import { promptInput } from "./prompt";
import { reportLine, taskKey } from "./rails";
import {
  TOOL_ACTIVITY_COMMAND,
  TOOL_ACTIVITY_PROMPT_MARKER,
  toolActivity,
} from "./scenarios/toolActivity";
import { settingsSection } from "./settings";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * FORK-1031, the captain's ask: every Infinitary tool and the command-line
 * tool hook into their display, each call showing "the command that was ran
 * and the data that was returned", behind a setting on by default.
 *
 * - Promised result: the page at `/live/recent` lists the first mate's tool
 *   call, a crewmate's tool calls and its command under its task's key, and
 *   the person's own `infinitary-axi` command with what it printed and a
 *   token in it hidden; the switch is on at first, and off by keys it closes
 *   the page, still off after a restart, and on again it answers with nothing
 *   kept.
 * - Data: one crewmate commissioned to list its stops; one task search typed
 *   with a GitHub-shaped token in its words.
 * - Completion signal: the feed's JSON events and `data-tool-activity-section`.
 * - Platform prerequisites: `/bin/sh` and the system's curl, which the
 *   launcher uses.
 * - Shared resources: one claimed loopback port; the command's link goes into
 *   a scratch folder through `INFINITARY_INBOX_LINK_DIR`.
 */

type Shown = {
  seq: number;
  kind: "tool" | "command";
  tool: string;
  ran: string;
  caller: string;
  outcome: "ok" | "error";
  args: string;
  returned: string;
};

let launched: LaunchedApp | undefined;
test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

/** A line run by `sh` as a person's own script runs it. */
function sh(line: string): Promise<{ stdout: string; exitCode: number }> {
  return new Promise((done) => {
    execFile(
      "/bin/sh",
      ["-c", line],
      { env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME } },
      (error, stdout) =>
        done({ stdout, exitCode: error ? Number((error as { code?: number }).code ?? 1) : 0 }),
    );
  });
}

async function shown(port: number): Promise<{ newest: number; events: Shown[] }> {
  const answer = await fetch(`http://127.0.0.1:${port}/live/recent`);
  expect(answer.status).toBe(200);
  return (await answer.json()) as { newest: number; events: Shown[] };
}

async function refused(port: number): Promise<boolean> {
  return fetch(`http://127.0.0.1:${port}/live/recent`).then(
    () => false,
    () => true,
  );
}

async function integrations(page: Page, app: LaunchedApp["app"]) {
  await runFromSearch(app, page, "settings.integrations");
  const tab = settingsSection(page, "integrations");
  const section = tab.locator("[data-tool-activity-section]");
  return {
    tab,
    section,
    toggle: section.getByRole("switch", { name: m.settingsToolActivityToggle() }),
  };
}

test("each tool call and Infinitary command shows on the live page, behind a switch that is on at first", async () => {
  const port = await claimedPort();
  const linkDir = scratchDir("infinitary-tool-activity-link-");
  const env = {
    INFINITARY_TOOL_ACTIVITY_PORT: String(port),
    INFINITARY_INBOX_LINK_DIR: linkDir,
  };
  launched = await launchApp({ withMockProvider: true, scenarios: [toolActivity], env });
  const { app, page } = launched;

  const title = `${TOOL_ACTIVITY_PROMPT_MARKER} for the tool call page`;
  const input = promptInput(page);
  await input.fill(`${SPAWN_PROMPT_MARKER} ${title}`);
  await input.press("Enter");
  await leaveConversation(page);
  const key = await taskKey(page, title);
  await expect(reportLine(page, key).last()).toBeVisible({ timeout: 30_000 });

  await expect
    .poll(async () => (await shown(port)).events.map((event) => [event.caller, event.tool]), {
      timeout: 15_000,
    })
    .toEqual(
      expect.arrayContaining([
        [FIRST_MATE_CALLER, "spawn_crewmate"],
        [key, TOOL_ACTIVITY_COMMAND],
        [key, "infinitary-task-axi"],
      ]),
    );
  const crew = (await shown(port)).events.filter((event) => event.caller === key);
  expect(crew.find((event) => event.tool === TOOL_ACTIVITY_COMMAND)).toMatchObject({
    kind: "command",
    ran: TOOL_ACTIVITY_COMMAND,
    outcome: "ok",
  });
  expect(crew.find((event) => event.tool === "infinitary-task-axi")?.ran).toMatch(
    /^infinitary-task-axi report .*Listed this task/,
  );

  const first = await integrations(page, app);
  await expect(first.section).toHaveAttribute("data-tool-activity-section", "on");
  await expect(first.toggle).toBeChecked();
  await expect(first.section).toContainText(
    m.settingsToolActivityWhere({ port: String(TOOL_ACTIVITY_PORT) }),
  );

  const commandBox = first.tab.locator("[data-inbox-section]");
  const commandSwitch = commandBox.getByRole("switch", { name: INBOX_WORDS.toggle });
  await focusOn(commandSwitch);
  await pressKey(commandSwitch, "Space");
  await expect(commandBox).toHaveAttribute("data-inbox-section", "on");
  const line = (await page.locator("[data-inbox-line]").textContent()) ?? "";
  const token = "ghp_k3pT0kenInTheWords0123456789abcdEF";
  const searched = await sh(`${line} task search "deploy key ${token}"`);
  expect(searched.exitCode).toBe(0);
  await expect
    .poll(async () => (await shown(port)).events.some((event) => event.caller === PERSON_CALLER))
    .toBe(true);
  const typed = (await shown(port)).events.filter((event) => event.caller === PERSON_CALLER);
  expect(typed).toHaveLength(1);
  expect(typed[0]).toMatchObject({
    kind: "command",
    tool: "infinitary-axi",
    ran: "infinitary-axi task search 'deploy key [redacted token]'",
    outcome: "ok",
  });
  // What came back is what the command printed, with the token in its words hidden.
  expect(typed[0]?.returned.trimEnd()).toBe(
    searched.stdout.replaceAll(token, "[redacted token]").trimEnd(),
  );
  expect(JSON.stringify(await shown(port))).not.toContain(token);

  await focusOn(first.toggle);
  await pressKey(first.toggle, "Space");
  await expect(first.section).toHaveAttribute("data-tool-activity-section", "off");
  await expect(first.section).toContainText(m.settingsToolActivityOff());
  await expect.poll(() => refused(port)).toBe(true);

  const { userDataDir, homeDir } = launched;
  await launched.close();
  launched = await launchApp({
    withMockProvider: true,
    scenarios: [toolActivity],
    env,
    userDataDir,
    homeDir,
  });
  const second = await integrations(launched.page, launched.app);
  await expect(second.section).toHaveAttribute("data-tool-activity-section", "off");
  await expect(second.toggle).not.toBeChecked();
  expect(await refused(port)).toBe(true);

  await focusOn(second.toggle);
  await pressKey(second.toggle, "Space");
  await expect(second.section).toHaveAttribute("data-tool-activity-section", "on");
  await expect.poll(() => refused(port)).toBe(false);
  expect(await shown(port)).toMatchObject({ newest: 0, events: [] });
});
