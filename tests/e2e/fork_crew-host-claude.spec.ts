import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { expect, test } from "@playwright/test";
import { reportSummary } from "@shared/feed";
import { hostSideOf } from "../../src/core/crewHost/fork_hostedTasks";
import { seeHosts } from "../../src/core/crewHost/fork_hostFolder";
import { hostLabel } from "../../src/core/crewHost/fork_hostJob";
import { ACTION_GATE_ASK_MS } from "../../src/core/helper/homeActionGate";
import { appPathsFor, crewmatePlacedDir } from "../../src/core/paths";
import { runLabelOf } from "../../src/shared/codeNames";
import { scratchDir } from "../helpers/scratchDirs";
import { launchClaudeCrew } from "./claudeCrew";
import { CLAUDE_CREW_PROMPT_MARKER } from "./crewScripts";
import { type CrewHostRun, crewHostRun } from "./fork_crewHosts";
import { askFirstmate } from "./lastTurn";
import type { LaunchedApp } from "./launch";
import { type MockProviderServer, SPAWN_PROMPT_MARKER, startMockProvider } from "./mockProvider";
import { reportLine } from "./rails";
import { readSavedData } from "./savedData";
import {
  COMMAND_MARKER,
  COMMAND_PROGRESS,
  COMMAND_SUMMARY,
  GATE_MARKER,
  GATE_SUMMARY,
  gatedFile,
  goFile,
  replacedApp,
  startsOf,
} from "./scenarios/fork_replacedApp";
import { afterStandIn } from "./serviceManagerStandIn";
import { MAC_ONLY_TAG } from "./tags";

/**
 * The fork's hot swap plan (2026-12-30), part 6: "journeys with the scripted
 * client restart the app mid-turn and mid-command and read no cut turn, no
 * turn-resumed row, one answer per call, and a gate question that waited past
 * 60 seconds" (docs/helper/fork_crew-host.md). Two Claude crewmates of the home
 * run the real client against the stand-in model, each inside a command as the
 * app quits. Both commands end while no app is there, and what each asks next
 * waits longer than the gate's own limit before the app returns.
 */

let hosts: CrewHostRun | undefined;
let launched: LaunchedApp | undefined;
let mockProvider: MockProviderServer | undefined;

test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
  await mockProvider?.close();
  mockProvider = undefined;
  const testInfo = test.info();
  const kept = hosts;
  hosts = undefined;
  afterStandIn(kept?.manager ?? null, testInfo.status !== testInfo.expectedStatus, () =>
    testInfo.outputPath("service-manager"),
  );
});

const linesOf = (file: string): string[] =>
  existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [];

/** The task whose title keeps `marker`, as the board lists it. */
const taskNamed = (app: LaunchedApp, marker: string) =>
  app.page.evaluate(
    async (wanted) =>
      (await window.infinitary.tasks.board()).tasks.find((task) => task.title.includes(wanted)) ??
      null,
    marker,
  );

test("two Claude crewmates work through a restart of the app, and nothing of their turns is cut or said twice", {
  tag: MAC_ONLY_TAG,
}, async () => {
  test.skip(process.platform !== "darwin", "A crew host is a launchd job, which only a Mac has.");
  test.setTimeout(360_000);
  const dir = scratchDir("infinitary-crew-host-claude-");
  const on = crewHostRun();
  hosts = on;
  mockProvider = await startMockProvider({ scenarios: [replacedApp(dir)] });
  const provider = mockProvider;
  launched = await launchClaudeCrew({ env: on.env, reuseMockProvider: provider });
  const { userDataDir, homeDir } = launched;
  const crew = [
    { title: `paint the bow ${GATE_MARKER}`, marker: GATE_MARKER, who: "gate" },
    { title: `paint the stern ${COMMAND_MARKER}`, marker: COMMAND_MARKER, who: "command" },
  ] as const;

  await test.step("both crewmates are inside a command in a crew host", async () => {
    for (const { title, who } of crew) {
      await askFirstmate(
        (launched as LaunchedApp).page,
        `${SPAWN_PROMPT_MARKER} ${title} ${CLAUDE_CREW_PROMPT_MARKER}`,
      );
      await expect.poll(() => linesOf(startsOf(dir, who)), { timeout: 90_000 }).toHaveLength(1);
    }
  });
  const ids: string[] = [];
  for (const { marker } of crew) {
    const task = await taskNamed(launched, marker);
    if (!task) throw new Error(`No task keeps ${marker} in its title.`);
    ids.push(task.id);
  }
  const { crewmatesDir } = appPathsFor(userDataDir);
  for (const id of ids) expect(existsSync(`${hostSideOf(crewmatesDir, id)}/holder`)).toBe(true);
  const [host] = await seeHosts(userDataDir);
  if (!host) throw new Error("The app started no crew host.");
  const label = hostLabel(runLabelOf("dev"), host.id);

  await test.step("the app quits, both commands end, and what they ask waits past the gate's limit", async () => {
    await launched?.close();
    launched = undefined;
    expect(on.manager.running(label)).toBe(true);
    const before = provider.requests();
    writeFileSync(goFile(dir), "");
    // The first crewmate's command ended, so its model was asked what comes next.
    await expect.poll(() => provider.requests(), { timeout: 30_000 }).toBeGreaterThan(before);
    await wait(ACTION_GATE_ASK_MS + 5_000);
    expect(existsSync(gatedFile(dir))).toBe(false);
  });

  await test.step("the app returns, and each crewmate goes on to its report", async () => {
    launched = await launchClaudeCrew({
      env: on.env,
      reuseMockProvider: provider,
      userDataDir,
      homeDir,
    });
    const { page } = launched;
    for (const [marker, summary] of [
      [GATE_MARKER, GATE_SUMMARY],
      [COMMAND_MARKER, COMMAND_SUMMARY],
    ] as const) {
      const task = await taskNamed(launched, marker);
      await expect(
        reportLine(page, task?.key ?? "").filter({ hasText: reportSummary(summary) }),
      ).toBeVisible({ timeout: 60_000 });
    }
  });

  await test.step("each call ran once, in the one host and the one turn", async () => {
    expect(linesOf(gatedFile(dir))).toEqual(["gated"]);
    for (const { who } of crew) expect(linesOf(startsOf(dir, who))).toEqual(["started"]);
    expect(on.manager.runs(label)).toHaveLength(1);
    const headers = provider.requestHeaders();
    const fromClaude = provider
      .requestBodies()
      .filter((_, index) => headers[index]?.["user-agent"]?.startsWith("claude-cli/") === true);
    for (const { marker } of crew) {
      const asked = fromClaude.filter((body) => body.includes(marker));
      const firsts = asked.filter((body) => !body.includes('"tool_result"'));
      expect(firsts).toHaveLength(1);
    }
    readSavedData(userDataDir, (db) => {
      expect(
        db.prepare("SELECT payload FROM inbox WHERE payload LIKE '%turn-resumed%'").all(),
      ).toEqual([]);
      const progress = db
        .prepare("SELECT text FROM task_events WHERE text LIKE ?")
        .all(`%${COMMAND_PROGRESS}%`);
      expect(progress).toHaveLength(1);
    });
    for (const id of ids) {
      const calls = linesOf(
        `${crewmatePlacedDir(appPathsFor(userDataDir), id)}/calls.jsonl`,
      ).flatMap((line) => {
        const { callId } = JSON.parse(line) as { callId?: string };
        return callId ? [callId] : [];
      });
      expect(calls.length).toBeGreaterThan(0);
      expect(new Set(calls).size).toBe(calls.length);
    }
  });
});
