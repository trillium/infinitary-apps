import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { INFINITARY_COMMAND } from "../../src/core/integrations";
import { CONNECTOR_ABILITIES } from "../../src/shared/connector";
import { INBOX_WORDS } from "../../src/shared/integrations";
import {
  BROKEN_EDITS,
  CHECKOUT,
  DEV_PROBE_EDITS,
  DEV_PROBE_HOME_WORDS,
  toolLayerCheckout,
} from "../helpers/fork_toolLayerCheckout";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { MOCK_FM_DONE_TEXT, SPAWN_PROMPT_MARKER } from "./mockProvider";
import { promptInput } from "./prompt";
import { readSavedData } from "./savedData";
import {
  TOOL_LAYER_CREW_MARKER,
  TOOL_LAYER_CREW_REPORT,
  TOOL_LAYER_FIRSTMATE_MARKER,
  toolLayerReload,
} from "./scenarios/fork_toolLayerReload";
import { settingsSection } from "./settings";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * A developer reloads the connector's tools in the running app
 * (docs/connector.md, "Reloading the tools"). The captain: "I want to be
 * able to do this in developer mode rather than in like production build
 * mode over and over again", and "that shouldn't have to cause the inner
 * agents to even observe that anything has changed."
 *
 * - Promised result: after the reload command runs on a checkout whose
 *   tools gained `dev_probe` and reworded `home`, the connected program's
 *   next `tools/list` holds both and a call of `dev_probe` answers, in the
 *   app process that was already running. A checkout whose tools cannot
 *   load is refused and the loaded tools go on answering. `--off` brings the
 *   build's own tools back.
 * - Promised result: the first mate and a crewmate that were each in the
 *   middle of a turn are sent nothing and lose nothing while all of that
 *   happens, and finish their turns once the stand-in lets them go.
 * - Not walked here: the consent gate across a reload, a call that waits
 *   across one, and each way a layer is refused
 *   (src/core/connector/fork_toolLayer.test.ts).
 * - Data: one connected program, seeded in the data folder the way the
 *   connect card leaves it; the checkouts are copies of this one with a
 *   developer's edits (tests/helpers/fork_toolLayerCheckout.ts).
 * - Completion signal: the program's own `tools/list` and `tools/call`
 *   answers read from a shell, the command's printed answer, the app's
 *   process number, the stand-in's count of model requests and the task
 *   events the record holds.
 * - Platform prerequisites: `/bin/sh`; the hermetic launcher only.
 * - Shared resources: none; the link goes into a scratch folder through
 *   `INFINITARY_INBOX_LINK_DIR`, never the real `/usr/local/bin`.
 */

const SERVICE = "duet";
const CREW_TITLE = `${TOOL_LAYER_CREW_MARKER} before the tide`;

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

type Listed = { name: string; description: string };

async function listed(line: string): Promise<Listed[]> {
  return ((await rpc(line, "tools/list", {})).result as { tools: Listed[] }).tools;
}

type Answer = {
  state: string;
  serving?: string;
  why?: string | string[];
  added?: string[];
  removed?: string[];
  layer?: { sha256: string; copied: string[] };
};

/** The reload command, run by the Node this test runs under, with its printed answer and exit status. */
function reload(dataDir: string, args: string[]): Promise<{ answer: Answer; status: number }> {
  return new Promise((done, fail) => {
    execFile(
      process.execPath,
      [join(CHECKOUT, "scripts/fork_tool-layer.ts"), "--data-dir", dataDir, ...args],
      { maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        try {
          done({
            answer: JSON.parse(stdout) as Answer,
            status: typeof error?.code === "number" ? error.code : 0,
          });
        } catch {
          fail(new Error(`the reload command printed no answer: ${stdout}\n${stderr}`));
        }
      },
    );
  });
}

test("a developer's changed tools load into the running app, and the agents at work are sent nothing", async () => {
  test.setTimeout(240_000);
  const userDataDir = scratchDir("infinitary-tool-layer-");
  mkdirSync(join(userDataDir, "connector"), { recursive: true });
  // e2e-fixture: input -- Seed the saved connector file the way the connect card leaves it, which the app reads at start.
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
          grants: [],
          asked: { abilities: [...CONNECTOR_ABILITIES], grants: [] },
          connectedAt: Date.now(),
          picks: [],
          channels: {},
        },
      ],
    }),
  );
  const linkDir = scratchDir("infinitary-tool-layer-link-");
  launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    scenarios: [toolLayerReload],
    env: { INFINITARY_INBOX_LINK_DIR: linkDir },
  });
  const { app, page } = launched;
  const standIn = launched.mockProvider;
  if (!standIn) throw new Error("the launch started no stand-in model");
  const appProcess = () => app.evaluate(() => process.pid);
  const taskEvents = () =>
    readSavedData(
      userDataDir,
      (db) => (db.prepare("SELECT COUNT(*) AS n FROM task_events").get() as { n: number }).n,
    );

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
    await pressKey(page.locator("body"), "Escape");
    return shown;
  });

  const own = await listed(line);
  expect(own.map((one) => one.name)).not.toContain("dev_probe");

  const taskId = await test.step("a crewmate and the first mate are each mid-turn", async () => {
    const input = promptInput(page);
    await expect(input).toBeEnabled({ timeout: 30_000 });
    await input.fill(`${SPAWN_PROMPT_MARKER} ${CREW_TITLE}`);
    await input.press("Enter");
    await expect.poll(() => standIn.heldThreadAnswers(), { timeout: 90_000 }).toBe(1);
    await input.fill(`${TOOL_LAYER_FIRSTMATE_MARKER}?`);
    await input.press("Enter");
    await expect.poll(() => standIn.heldThreadAnswers(), { timeout: 60_000 }).toBe(2);
    return page.evaluate(async (title) => {
      const board = await window.infinitary.tasks.board();
      return board.tasks.find((task) => task.title === title)?.id ?? "";
    }, CREW_TITLE);
  });
  expect(taskId).not.toBe("");

  const before = {
    process: await appProcess(),
    requests: standIn.requests(),
    events: taskEvents(),
  };

  await test.step("the changed tools load with no restart", async () => {
    const { answer, status } = await reload(userDataDir, [
      "--root",
      toolLayerCheckout(DEV_PROBE_EDITS),
    ]);
    expect(answer, JSON.stringify(answer)).toMatchObject({
      state: "loaded",
      added: ["dev_probe"],
      removed: [],
      layer: { copied: [] },
    });
    expect(status).toBe(0);
    expect(answer.serving).toBe(answer.layer?.sha256);

    const now = await listed(line);
    expect(now.map((one) => one.name).sort()).toEqual(
      [...own.map((one) => one.name), "dev_probe"].sort(),
    );
    expect(now.find((one) => one.name === "home")?.description).toBe(DEV_PROBE_HOME_WORDS);
    const called = (await rpc(line, "tools/call", {
      name: "dev_probe",
      arguments: { echo: "ahoy" },
    })) as { result: { isError?: boolean; content: { text: string }[] } };
    expect(called.result.isError).toBeFalsy();
    expect(JSON.parse(called.result.content[0]?.text ?? "null")).toEqual({ echoed: "ahoy" });
  });

  await test.step("tools that cannot load are refused, and the loaded ones go on answering", async () => {
    const { answer, status } = await reload(userDataDir, [
      "--root",
      toolLayerCheckout({ ...DEV_PROBE_EDITS, ...BROKEN_EDITS }),
    ]);
    expect(answer, JSON.stringify(answer)).toMatchObject({ state: "refused" });
    expect(answer.why).toContain("this tool file throws as it loads");
    expect(status).toBe(1);
    expect((await listed(line)).map((one) => one.name)).toContain("dev_probe");
  });

  await test.step("off brings the build's own tools back", async () => {
    const { answer, status } = await reload(userDataDir, ["--off"]);
    expect(answer, JSON.stringify(answer)).toMatchObject({
      state: "own",
      serving: "own",
      removed: ["dev_probe"],
    });
    expect(status).toBe(0);
    expect(await listed(line)).toEqual(own);
    expect((await reload(userDataDir, ["--status"])).answer).toMatchObject({
      state: "own",
      serving: "own",
    });
  });

  await test.step("the app is the one that was running, and the agents were sent nothing", async () => {
    expect(await appProcess()).toBe(before.process);
    // Each turn is still waiting on the model, as it was: nothing ended it or started it again.
    expect(standIn.heldThreadAnswers()).toBe(2);
    expect(standIn.requests()).toBe(before.requests);
    expect(taskEvents()).toBe(before.events);
  });

  await test.step("both finish their turns as they would have", async () => {
    standIn.releaseThreadAnswer();
    const outcome = () =>
      page.evaluate(
        async (id) => (await window.infinitary.tasks.detail(id))?.outcome ?? "",
        taskId,
      );
    await expect.poll(outcome, { timeout: 60_000 }).toContain(TOOL_LAYER_CREW_REPORT);
    const lastTurn = () => page.evaluate(() => window.infinitary.conversation.lastTurn());
    await expect
      .poll(async () => (await lastTurn())?.reply?.text ?? "", { timeout: 60_000 })
      .toContain(MOCK_FM_DONE_TEXT);
    expect((await lastTurn())?.you).toContain(TOOL_LAYER_FIRSTMATE_MARKER);
    expect(await appProcess()).toBe(before.process);
  });
});
