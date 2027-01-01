import { execFile } from "node:child_process";
import { join } from "node:path";
import { chromium, expect, type Page, test } from "@playwright/test";
import { INBOX_WORDS } from "@shared/integrations";
import { PERSON_CALLER } from "../../src/core/toolActivity/toolActivity";
import { COMPUTER } from "../../src/shared/deviceNames";
import { chromiumLaunchOptions } from "../helpers/browserChromiumTemp";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { chooseWhereFirstMateLives } from "./firstLaunch";
import { type LaunchedApp, launchApp } from "./launch";
import { taskKey } from "./rails";
import {
  TOOL_ACTIVITY_COMMAND,
  TOOL_ACTIVITY_PROMPT_MARKER,
  toolActivity,
} from "./scenarios/toolActivity";
import { settingsSection } from "./settings";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";
import {
  ask,
  homeAndComputer,
  MINI,
  projectWithOrigin,
  stopHomesAndComputers,
} from "./workComputerSecrets";

/**
 * The tool-call feed shows what other computers ran (docs/tool-activity.md,
 * "Calls on other computers"): the Infinitary tool calls and commands of a
 * crewmate placed on another computer, and the commands typed on a computer
 * whose window controls the first mate, under the first mate's one switch.
 * The original ask: each call shows "the command that was ran and the data
 * that was returned".
 *
 * - Promised result: the first mate's `/live/recent` lists a placed
 *   crewmate's command and tool call under its task's key, and a command
 *   typed at the window's computer under the person, each once and each
 *   named for the computer it ran on, with a token in the typed words hidden.
 * - Data: one crewmate commissioned to list its stops, in a project that runs
 *   on the Mac mini; one task search typed with a GitHub-shaped token.
 * - Completion signal: the feed's JSON events.
 * - Platform prerequisites: `/bin/sh` and the system's curl, which the
 *   launcher uses.
 * - Shared resources: one claimed loopback port per test; the command's link
 *   goes into a scratch folder through `INFINITARY_INBOX_LINK_DIR`.
 * - Pictures: with `INFINITARY_TOOL_ACTIVITY_EVIDENCE` set, the live page as
 *   a sidecar display shows it, in that folder.
 */

const HOME_MAC = "Home Mac";
const WINDOW_MAC = "Window Mac";

type Shown = {
  seq: number;
  kind: "tool" | "command";
  tool: string;
  ran: string;
  caller: string;
  computer?: string;
  outcome: "ok" | "error";
  args: string;
  returned: string;
};

const launched: LaunchedApp[] = [];
test.afterEach(async () => {
  for (const app of launched.splice(0)) await app.close();
  await stopHomesAndComputers();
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

async function shown(port: number): Promise<Shown[]> {
  const answer = await fetch(`http://127.0.0.1:${port}/live/recent`);
  expect(answer.status).toBe(200);
  return ((await answer.json()) as { events: Shown[] }).events;
}

/** The live page as a sidecar display draws it, once it names `computer`, when the run keeps pictures. */
async function picture(port: number, name: string, computer: string): Promise<void> {
  const dir = process.env.INFINITARY_TOOL_ACTIVITY_EVIDENCE;
  if (!dir || test.info().repeatEachIndex > 0) return;
  const browser = await chromium.launch(chromiumLaunchOptions({}));
  try {
    for (const theme of ["dark", "light"]) {
      const page = await browser.newPage({ viewport: { width: 640, height: 868 } });
      await page.goto(`http://127.0.0.1:${port}/live?theme=${theme}`);
      await expect(page.getByText(computer, { exact: true }).first()).toBeVisible();
      await page.screenshot({ path: join(dir, `${name}-${theme}.png`) });
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

/** Turns the command on in the first mate's Settings and reads the line it shows. */
async function commandLine(app: LaunchedApp, page: Page): Promise<string> {
  await runFromSearch(app.app, page, "settings.integrations");
  const box = settingsSection(page, "integrations").locator("[data-inbox-section]");
  const toggle = box.getByRole("switch", { name: INBOX_WORDS.toggle });
  await focusOn(toggle);
  await pressKey(toggle, "Space");
  await expect(box).toHaveAttribute("data-inbox-section", "on");
  return (await page.locator("[data-inbox-line]").textContent()) ?? "";
}

test("a command typed at a computer whose window controls the first mate shows on its feed, named for that computer", async () => {
  test.setTimeout(240_000);
  const port = await claimedPort();
  const linkDir = scratchDir("infinitary-tool-activity-window-link-");
  const home = await launchApp({
    withMockProvider: true,
    env: {
      INFINITARY_TOOL_ACTIVITY_PORT: String(port),
      INFINITARY_INBOX_LINK_DIR: linkDir,
      INFINITARY_DEVICE_NAME: HOME_MAC,
    },
  });
  launched.push(home);
  const homeLine = await commandLine(home, home.page);
  const invite = await home.page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));

  const joined = await launchApp({ env: { INFINITARY_DEVICE_NAME: WINDOW_MAC } });
  launched.push(joined);
  const first = joined.page;
  await chooseWhereFirstMateLives(first, "running");
  await first.locator("[data-join-chip]").click();
  await first.getByLabel(`The link from your other ${COMPUTER.one}`).fill(invite.link);
  await first.getByRole("button", { name: "Continue" }).click();
  await first.getByRole("button", { name: "Control it from here" }).click();
  await expect(first.locator("[data-remote-control]")).toHaveAttribute("data-freshness", "live", {
    timeout: 30_000,
  });

  // The same line, aimed at the window's own data folder: its door runs the command there.
  const windowLine = homeLine.replace(home.userDataDir, joined.userDataDir);
  expect(windowLine).not.toBe(homeLine);
  const token = "ghp_k3pT0kenInTheWords0123456789abcdEF";
  const searched = await sh(`${windowLine} task search "deploy key ${token}"`);
  expect(searched.exitCode, searched.stdout).toBe(0);

  await expect
    .poll(async () => (await shown(port)).some((event) => event.computer === WINDOW_MAC), {
      timeout: 15_000,
    })
    .toBe(true);
  const typed = (await shown(port)).filter((event) => event.caller === PERSON_CALLER);
  // Once: the first mate's answer to the relayed search is not a second call on its feed.
  expect(typed).toHaveLength(1);
  expect(typed[0]).toMatchObject({
    kind: "command",
    tool: "infinitary-axi",
    ran: "infinitary-axi task search 'deploy key [redacted token]'",
    caller: PERSON_CALLER,
    computer: WINDOW_MAC,
    outcome: "ok",
  });
  // What came back is what the command printed at the window's computer, the token hidden.
  expect(typed[0]?.returned.trimEnd()).toBe(
    searched.stdout.replaceAll(token, "[redacted token]").trimEnd(),
  );
  expect(JSON.stringify(await shown(port))).not.toContain(token);
  await picture(port, "live-window-command", WINDOW_MAC);
});

test("a crewmate placed on a computer that runs work shows its command and tool call on the home's feed, named for that computer", async () => {
  test.setTimeout(240_000);
  const port = await claimedPort();
  const { app: home, deviceId } = await homeAndComputer([toolActivity], {
    INFINITARY_TOOL_ACTIVITY_PORT: String(port),
  });
  const { page } = home;
  const { repo } = await page.evaluate(
    async ({ path, device }) => {
      const result = await window.infinitary.repos.setup({ kind: "adopt", path, name: "website" });
      await window.infinitary.devices.runsOn(result.repo.id, device);
      return result;
    },
    { path: projectWithOrigin(), device: deviceId },
  );
  const title = "List the stops on the Mac mini";
  // The crewmate's brief carries the captain's words, which name the scenario's marker.
  const words = `Please ${TOOL_ACTIVITY_PROMPT_MARKER} in website.`;
  // e2e-typed-words: the captain asks for a task in the project that runs on the Mac mini
  await ask(home, words, [
    {
      name: "spawn_crewmate",
      args: {
        title,
        goal: "The task's stops are listed.",
        user_words: words,
        repo_id: repo.id,
        shape: { skipped_plan_because: "One command and a report" },
      },
    },
  ]);
  const key = await taskKey(page, title);

  await expect
    .poll(
      async () =>
        (await shown(port))
          .filter((event) => event.caller === key)
          .map((event) => [event.tool, event.computer]),
      { timeout: 90_000 },
    )
    .toEqual([
      [TOOL_ACTIVITY_COMMAND, MINI],
      ["infinitary-task-axi", MINI],
    ]);
  const crew = (await shown(port)).filter((event) => event.caller === key);
  expect(crew[0]).toMatchObject({ kind: "command", ran: TOOL_ACTIVITY_COMMAND, outcome: "ok" });
  expect(crew[1]).toMatchObject({
    kind: "command",
    ran: expect.stringMatching(/^infinitary-task-axi report .*Listed this task/),
    outcome: "ok",
  });
  await picture(port, "live-placed-crewmate", MINI);
});
