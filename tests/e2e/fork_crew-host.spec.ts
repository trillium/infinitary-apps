import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import electronPath from "electron";
import { hostSideOf } from "../../src/core/crewHost/fork_hostedTasks";
import { seeHosts } from "../../src/core/crewHost/fork_hostFolder";
import { hostLabel } from "../../src/core/crewHost/fork_hostJob";
import type { CrewScript, Heard } from "../../src/core/crewHost/fork_scriptedCrew";
import { agentPlist } from "../../src/core/helper/serviceLifecycle";
import { appPathsFor } from "../../src/core/paths";
import { runLabelOf } from "../../src/shared/codeNames";
import { scratchDir } from "../helpers/scratchDirs";
import { runEnv } from "./commandRun";
import { builtAppDir } from "./launch";
import {
  afterStandIn,
  type ServiceManagerStandIn,
  serviceManagerStandIn,
} from "./serviceManagerStandIn";
import { MAC_ONLY_TAG } from "./tags";

/**
 * The fork's hot swap plan (2026-12-30), part 5: "a journey stops the app's
 * process and reads a scripted conversation in the host still streaming, then
 * the app returns and reads every event once" (docs/helper/fork_crew-host.md).
 * The app is the built one as its own launchd job runs it, and the host is the
 * job it starts, both under the stand-in for this account's launchd. Data: a
 * throwaway data folder and one scripted conversation, with no model behind it.
 * Completion: the host's outbox, what each start of the app wrote down that it
 * heard, and the stand-in's record of runs.
 */

const APP_LABEL = runLabelOf("dev");
const TASK = "task-scripted";
const WORDS = 600;
/** Long enough for the app to stop, start again and still find the turn running on a slow Mac. */
const EVERY_MS = 100;

let standIn: ServiceManagerStandIn | null = null;
test.afterEach(() => {
  const testInfo = test.info();
  const kept = standIn;
  standIn = null;
  afterStandIn(kept, testInfo.status !== testInfo.expectedStatus, () =>
    testInfo.outputPath("service-manager"),
  );
});

/** The whole lines of a file another process is still writing. */
function linesOf<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .slice(0, -1)
    .map((line) => JSON.parse(line) as T);
}

test("a conversation in a crew host streams on while the app is stopped, and the returning app hears all of it once", {
  tag: MAC_ONLY_TAG,
}, async () => {
  test.skip(process.platform !== "darwin", "A crew host is a launchd job, which only a Mac has.");
  test.setTimeout(240_000);
  const userDataDir = scratchDir("infinitary-crew-host-journey-");
  const cwd = scratchDir("infinitary-crew-host-copy-");
  const script: CrewScript = {
    task: TASK,
    cwd,
    scratch: join(cwd, "temp"),
    turn: {
      words: WORDS,
      everyMs: EVERY_MS,
      calls: [{ at: WORDS - 20, tool: "note_progress", args: { text: "nearly there" } }],
    },
    heard: join(scratchDir("infinitary-crew-host-heard-"), "heard.jsonl"),
  };
  const scriptFile = join(cwd, "script.json");
  writeFileSync(scriptFile, JSON.stringify(script));
  const manager = serviceManagerStandIn(scratchDir("infinitary-crew-host-manager-home-"));
  standIn = manager;
  const plist = join(cwd, "app.plist");
  writeFileSync(
    plist,
    agentPlist({
      label: APP_LABEL,
      launcher: { executable: electronPath as unknown as string, args: [builtAppDir()] },
      command: ["run"],
      keepAlive: { afterFailure: {} },
      interactive: true,
      log: join(cwd, "app.log"),
      env: await runEnv(userDataDir, {
        ...manager.env,
        INFINITARY_CREW_HOST: "1",
        INFINITARY_CREW_HOST_SCRIPT: scriptFile,
      }),
    }),
  );
  const outbox = join(hostSideOf(appPathsFor(userDataDir).crewmatesDir, TASK), "outbox.jsonl");
  const said = () => linesOf<{ event: { type: string } }>(outbox).length;
  const heard = () => linesOf<Heard>(script.heard);
  const words = (run: number) =>
    heard().flatMap((line) =>
      line.run === run && "event" in line && line.event.type === "assistant_delta"
        ? [line.event.text]
        : [],
    );
  const launchctl = (...args: string[]) =>
    expect(
      spawnSync(manager.env.INFINITARY_LAUNCHCTL ?? "", args, { encoding: "utf8" }),
    ).toMatchObject({ status: 0 });

  await test.step("the app starts a crew host and hears the conversation in it", async () => {
    launchctl("bootstrap", "gui/501", plist);
    await expect.poll(() => words(1).length, { timeout: 90_000 }).toBeGreaterThan(5);
  });
  const [host] = await seeHosts(userDataDir);
  if (!host) throw new Error("The app started no crew host.");
  const label = hostLabel(APP_LABEL, host.id);
  const [pid] = manager.runs(label);

  await test.step("stopping the app's job leaves the host talking", async () => {
    launchctl("bootout", `gui/501/${APP_LABEL}`);
    expect(manager.running(APP_LABEL)).toBe(false);
    const left = said();
    await expect.poll(said, { timeout: 30_000 }).toBeGreaterThan(left + 20);
    expect(manager.running(label)).toBe(true);
  });

  await test.step("the app returns and hears every word once, and answers the one tool call", async () => {
    launchctl("bootstrap", "gui/501", plist);
    await expect
      .poll(() => heard().filter((line) => "over" in line), { timeout: 120_000 })
      .toEqual([{ run: 2, over: true }]);
    expect(words(2)).toEqual(Array.from({ length: WORDS }, (_, index) => `${index + 1} `));
    expect(heard().filter((line) => "progress" in line)).toEqual([
      { run: 2, progress: "nearly there" },
    ]);
    expect(manager.runs(label)).toEqual([pid]);
  });
});
