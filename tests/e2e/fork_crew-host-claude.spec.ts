import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { expect, type Page, test } from "@playwright/test";
import type { GateRecord } from "@shared/actionGate";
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
  startsFile,
} from "./scenarios/fork_replacedApp";
import { afterStandIn } from "./serviceManagerStandIn";
import { MAC_ONLY_TAG } from "./tags";

/**
 * The fork's hot swap plan (2026-12-30), part 6: "journeys with the scripted
 * client restart the app mid-turn and mid-command and read no cut turn, no
 * turn-resumed row, one answer per call, and a gate question that waited past
 * 60 seconds" (docs/helper/fork_crew-host.md). Two Claude crewmates of the home
 * run the real client against the stand-in model. As the app quits, one waits
 * for its model and the other is inside a command. Both go on while no app is
 * there, and what each asks next waits longer than the gate's own limit before
 * the app returns.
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
const taskNamed = (page: Page, marker: string) =>
  page.evaluate(
    async (wanted) =>
      (await window.infinitary.tasks.board()).tasks.find((task) => task.title.includes(wanted)) ??
      null,
    marker,
  );

/** What the Claude client of the crewmate whose ask holds `marker` has asked the model, each by how many calls it answers. */
const askedBy = (provider: MockProviderServer, marker: string) => {
  const headers = provider.requestHeaders();
  return provider
    .requestBodies()
    .filter(
      (body, index) =>
        headers[index]?.["user-agent"]?.startsWith("claude-cli/") === true && body.includes(marker),
    )
    .map((body) => ({ body, answers: body.split('"tool_result"').length - 1 }));
};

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
  const { userDataDir, homeDir, page: first } = launched;
  const commission = async (marker: string, title: string, atWork: () => number) => {
    await askFirstmate(first, `${SPAWN_PROMPT_MARKER} ${title} ${CLAUDE_CREW_PROMPT_MARKER}`);
    await expect.poll(atWork, { timeout: 90_000 }).toBe(1);
    const task = await taskNamed(first, marker);
    if (!task) throw new Error(`No task keeps ${marker} in its title.`);
    return task;
  };

  const [commanded, gated] =
    await test.step("one crewmate is inside a command, one waits for its model, both in a crew host", async () => {
      const inCommand = await commission(
        COMMAND_MARKER,
        `paint the stern ${COMMAND_MARKER}`,
        () => linesOf(startsFile(dir)).length,
      );
      // Ask first holds from a crewmate's next message, so only the second one works under it.
      await first.evaluate(() => window.infinitary.settings.setCrewActions("ask"));
      const atModel = await commission(GATE_MARKER, `paint the bow ${GATE_MARKER}`, () =>
        provider.heldThreadAnswers(),
      );
      return [inCommand, atModel];
    });
  const paths = appPathsFor(userDataDir);
  for (const { id } of [commanded, gated])
    expect(existsSync(`${hostSideOf(paths.crewmatesDir, id)}/holder`)).toBe(true);
  const [host] = await seeHosts(userDataDir);
  if (!host) throw new Error("The app started no crew host.");
  const label = hostLabel(runLabelOf("dev"), host.id);

  await test.step("the app quits, both go on, and what they ask waits past the gate's limit", async () => {
    await launched?.close();
    launched = undefined;
    expect(on.manager.running(label)).toBe(true);
    writeFileSync(goFile(dir), "");
    provider.releaseThreadAnswer();
    await wait(ACTION_GATE_ASK_MS + 5_000);
    for (const marker of [GATE_MARKER, COMMAND_MARKER])
      expect(askedBy(provider, marker).map(({ answers }) => answers)).toEqual([0]);
  });

  await test.step("the app returns, and each crewmate goes on to its report", async () => {
    launched = await launchClaudeCrew({
      env: on.env,
      reuseMockProvider: provider,
      userDataDir,
      homeDir,
    });
    const { page } = launched;
    for (const [task, summary] of [
      [gated, GATE_SUMMARY],
      [commanded, COMMAND_SUMMARY],
    ] as const)
      await expect(
        reportLine(page, task.key ?? "").filter({ hasText: reportSummary(summary) }),
      ).toBeVisible({ timeout: 60_000 });
  });

  await test.step("the gate's question got the app's one answer", async () => {
    const detail = await launched?.page.evaluate(
      (id) => window.infinitary.tasks.detail(id),
      gated.id,
    );
    const verdicts = (detail?.events ?? []).flatMap((event) =>
      event.data?.actionGate ? [event.data.actionGate as GateRecord] : [],
    );
    expect(verdicts.map(({ run, step }) => ({ run, step }))).toEqual([{ run: false, step: "ask" }]);
    expect(existsSync(gatedFile(dir))).toBe(false);
    const [answer] = askedBy(provider, GATE_MARKER).filter(({ answers }) => answers === 1);
    expect(answer?.body).toContain(`${verdicts[0]?.key}`);
  });

  await test.step("each call ran once, in the one host and the one turn", async () => {
    expect(linesOf(startsFile(dir))).toEqual(["started"]);
    expect(on.manager.runs(label)).toHaveLength(1);
    for (const marker of [GATE_MARKER, COMMAND_MARKER])
      expect(askedBy(provider, marker).map(({ answers }) => answers)).toEqual([0, 1, 2]);
    readSavedData(userDataDir, (db) => {
      expect(
        db.prepare("SELECT payload FROM inbox WHERE payload LIKE '%turn-resumed%'").all(),
      ).toEqual([]);
      // The record says of no task that a restart cut it or that it carried on after one.
      expect(
        db.prepare("SELECT text FROM task_events WHERE text LIKE '%after the app reopened%'").all(),
      ).toEqual([]);
      const progress = db
        .prepare("SELECT text FROM task_events WHERE text LIKE ?")
        .all(`%${COMMAND_PROGRESS}%`);
      expect(progress).toHaveLength(1);
    });
    for (const { id } of [commanded, gated]) {
      const calls = linesOf(`${crewmatePlacedDir(paths, id)}/calls.jsonl`).flatMap((line) => {
        const { callId } = JSON.parse(line) as { callId?: string };
        return callId ? [callId] : [];
      });
      expect(calls.length).toBeGreaterThan(0);
      expect(new Set(calls).size).toBe(calls.length);
    }
  });
});
