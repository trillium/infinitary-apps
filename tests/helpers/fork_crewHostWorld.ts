import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CrewHost } from "../../src/core/crewHost/fork_crewHost";
import { CrewHosts } from "../../src/core/crewHost/fork_crewHosts";
import { openHostCommands } from "../../src/core/crewHost/fork_hostCommands";
import { hostSideOf } from "../../src/core/crewHost/fork_hostedTasks";
import { type HostBuild, hostsDir, seeHosts } from "../../src/core/crewHost/fork_hostFolder";
import {
  type CrewScript,
  type Heard,
  playScript,
  scriptedCrew,
} from "../../src/core/crewHost/fork_scriptedCrew";
import { scriptedSessions, type TurnScript } from "../../src/core/crewHost/fork_scriptedSession";
import { appPathsFor } from "../../src/core/paths";
import { removeUnlocking } from "../../src/core/removePastRefusals";
import { scratchDir } from "./scratchDirs";

/**
 * A data folder with crew hosts and starts of the app on it, all in this
 * process (docs/helper/fork_crew-host.md): the real host, its real door and
 * link, the real outbox and ledger, and a scripted conversation, with launchd
 * alone stood in by a start here. What needs a process of its own, such as the
 * app's end leaving the host's alone, is the journey's
 * (`tests/e2e/fork_crew-host.spec.ts`).
 */

export const TASK = "task-scripted";

export const buildNamed = (name: string): HostBuild => ({
  folder: `/builds/${name}`,
  version: "1.0.0",
  commit: null,
});

export function crewHostWorld(
  options: {
    dataDir?: string;
    restMs?: number;
    startMs?: number;
    turn?: TurnScript;
    /** Hears each line of the hosts' and the app's logs as it is written. */
    logged?: (line: string) => void;
  } = {},
) {
  const dataDir = options.dataDir ?? scratchDir("infinitary-crew-host-");
  const paths = appPathsFor(dataDir);
  const cwd = scratchDir("infinitary-crew-host-copy-");
  const script: CrewScript = {
    task: TASK,
    cwd,
    scratch: join(cwd, "temp"),
    turn: options.turn ?? { words: 10, everyMs: 0 },
    heard: join(scratchDir("infinitary-crew-host-heard-"), "heard.jsonl"),
  };
  const hosts: CrewHost[] = [];
  const apps: CrewHosts[] = [];
  const superseded: number[] = [];
  const log = (line: string) => options.logged?.(line);

  const startHost = async (id: string, build: HostBuild) => {
    const host = await CrewHost.start({
      dataDir,
      crewmatesDir: paths.crewmatesDir,
      dir: join(hostsDir(dataDir), id),
      id,
      build,
      factories: { claude: scriptedSessions },
      bind: async () => ({ backend: "claude", accountId: "script" }),
      commands: (keysDir) =>
        openHostCommands({
          keysDir,
          spawner: {
            spawn: () => {
              throw new Error("No command runs in this test.");
            },
          },
          binDir: join(__dirname, "../../resources/axi-bin"),
          version: "1.0.0",
        }),
      restMs: options.restMs ?? 60_000,
      log,
    });
    hosts.push(host);
    return host;
  };

  const lines = <T>(file: string): T[] => {
    try {
      // A line still being written ends in no newline yet.
      return readFileSync(file, "utf8")
        .split("\n")
        .slice(0, -1)
        .map((line) => JSON.parse(line) as T);
    } catch {
      return [];
    }
  };

  return {
    dataDir,
    paths,
    script,
    superseded,
    startHost,
    /** The app starts on this folder, from `build`, and greets the hosts there. */
    startApp: async (build = buildNamed("one")) => {
      const app: CrewHosts = await CrewHosts.start({
        dataDir,
        paths,
        build,
        jobs: {
          start: async (id) => {
            await startHost(id, build);
          },
          forget: async (_id, dir) => {
            await removeUnlocking(dir);
          },
        },
        ...scriptedCrew(script, () => app.run),
        superseded: (run) => superseded.push(run),
        now: Date.now,
        ...(options.startMs === undefined ? {} : { startMs: options.startMs }),
        log,
      });
      apps.push(app);
      await app.greeted();
      return app;
    },
    play: (app: CrewHosts) => playScript(script, app),
    /** What start `run` of the app heard the conversation say, in order. */
    words: (run: number) =>
      lines<Heard>(script.heard)
        .flatMap((line) =>
          line.run === run && "event" in line && line.event.type === "assistant_delta"
            ? [line.event.text]
            : [],
        )
        .join(""),
    heard: () => lines<Heard>(script.heard),
    /** The events in the task's outbox, which the host keeps until the app says they are kept. */
    outbox: () =>
      lines<{ seq: number; event: { type: string } } | { state: unknown }>(
        join(hostSideOf(paths.crewmatesDir, TASK), "outbox.jsonl"),
      ).flatMap((line) => ("seq" in line ? [line] : [])),
    hostIds: async () => (await seeHosts(dataDir)).map((host) => host.id),
    makeFolder: (...names: string[]) => {
      const dir = join(dataDir, ...names);
      mkdirSync(dir, { recursive: true });
      return dir;
    },
    end: async () => {
      await Promise.all(apps.splice(0).map((app) => app.close()));
      await Promise.all(hosts.splice(0).map((host) => host.stop()));
    },
  };
}

/** "1 2 3 " and on: every word of a script, each once and in order. */
export const everyWord = (words: number): string =>
  Array.from({ length: words }, (_, index) => `${index + 1} `).join("");
