import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { app } from "electron";
import { FileReach } from "../../src/core/files/fileReach";
import type { HostChildProcess, HostChildSpawner } from "../../src/core/host";
import { createAxiProcessSpawner } from "../../src/main/host/axiProcess";
import { createSetAsideProcessSpawner } from "../../src/main/host/setAsideProcess";
import { runWorkChild } from "../../src/main/workChild";
import { WORK_CHILD, workCommand } from "../../src/main/workCommand";

/**
 * A stand-in app for src/main/host/helperProcess.integration.test.ts, run as
 * Electron's main process. It starts as the app's main entry does
 * (src/main/index.ts): `work child <entry>` runs one helper; any other start
 * is a work run's parent, which asks one helper, by `TEST_HELPER_ASK`, at
 * the top level, where Electron is not ready yet: Electron is ready only once
 * the main module has finished. It prints what it heard, and each helper
 * process it started, as one JSON line.
 */

type Ask =
  | { kind: "copy"; home: string; stagingDir: string; paths: string[] }
  | { kind: "command"; tool: string; argv: string[]; cwd: string };

/**
 * How long a helper has to end once stopped. One that outlives it is ended
 * for good, so a failing run leaves no copy of the app behind, and noted.
 */
const HELPER_END_MS = 10_000;

const mainDir = dirname(fileURLToPath(import.meta.url));
const work = workCommand(process.argv, Boolean(process.defaultApp));

if (work?.[0] === WORK_CHILD) {
  await runWorkChild(work.slice(1), mainDir);
} else {
  const ask = JSON.parse(process.env.TEST_HELPER_ASK ?? "{}") as Ask;
  const readyWhenAsked = app.isReady();
  // A helper that could not start throws, as the work run's own callers hear it.
  const heard = await (ask.kind === "copy" ? copy(ask) : command(ask)).catch((error: Error) => ({
    threw: error.message,
  }));
  await new Promise<void>((done) =>
    process.stdout.write(`${JSON.stringify({ readyWhenAsked, ...heard })}\n`, () => done()),
  );
  app.exit(0);
}

type Helper = { pid: number | undefined; ended: Promise<boolean> };

/** The work run's spawner, noting each helper it starts and whether it ends. */
function noting(spawner: HostChildSpawner): { spawner: HostChildSpawner; helpers: Helper[] } {
  const helpers: Helper[] = [];
  return {
    helpers,
    spawner: {
      spawn: () => {
        const child = spawner.spawn();
        helpers.push({
          pid: child.pid,
          ended: new Promise((done) => child.onExit(() => done(true))),
        });
        return child;
      },
    },
  };
}

/**
 * Whether each helper ran in a process other than this one, and ended once
 * its caller stopped it while this process lived on.
 */
async function helpersSeen(helpers: Helper[]) {
  return Promise.all(
    helpers.map(async ({ pid, ended }) => {
      let timer: NodeJS.Timeout | undefined;
      const endedOnKill = await Promise.race([
        ended,
        new Promise<boolean>((done) => {
          timer = setTimeout(() => done(false), HELPER_END_MS);
        }),
      ]);
      clearTimeout(timer);
      if (!endedOnKill && pid) process.kill(pid, "SIGKILL");
      return { otherProcess: typeof pid === "number" && pid !== process.pid, endedOnKill };
    }),
  );
}

/**
 * Sets every path aside at once through the work run's spawner, as the home
 * asks for files tasks want at the same time: each in a program of its own,
 * all sharing one folder for Chromium's files, and each stopped once it answers.
 */
async function copy(ask: Extract<Ask, { kind: "copy" }>) {
  const { spawner, helpers } = noting(
    createSetAsideProcessSpawner(join(mainDir, "setAsideProcess.js")),
  );
  const reach = new FileReach({
    home: ask.home,
    protectedPlaces: [],
    stagingDir: ask.stagingDir,
    setAsideProcess: spawner,
    computer: async () => "Studio",
  });
  const answers = await Promise.all(
    ask.paths.map(async (path) => {
      try {
        const snapshot = await reach.snapshot(path);
        const staged = readFileSync(reach.stagedPath(snapshot.id));
        await reach.release(snapshot.id);
        return {
          size: snapshot.size,
          sha256: snapshot.sha256,
          stagedSha256: createHash("sha256").update(staged).digest("hex"),
        };
      } catch (error) {
        return { refused: (error as Error).message };
      }
    }),
  );
  return { answers, helpers: await helpersSeen(helpers) };
}

/** Runs one task command through the work run's spawner, answering no call, then stops it. */
async function command(ask: Extract<Ask, { kind: "command" }>) {
  const { spawner, helpers } = noting(createAxiProcessSpawner(join(mainDir, "axiProcess.js")));
  const child: HostChildProcess = spawner.spawn();
  const done = await new Promise<{ exitCode: number; stdout: string } | { ended: number | null }>(
    (resolve) => {
      child.onMessage((raw) => {
        const message = raw as { type?: string; exitCode?: number; stdout?: string };
        if (message.type === "done")
          resolve({ exitCode: Number(message.exitCode), stdout: String(message.stdout) });
      });
      child.onExit((code) => resolve({ ended: code }));
      child.postMessage({
        type: "run",
        tool: ask.tool,
        argv: ask.argv,
        bin: join(ask.cwd, ask.tool),
        cwd: ask.cwd,
        version: "0.0.0-test",
      });
    },
  );
  child.kill();
  return { ...done, helpers: await helpersSeen(helpers) };
}
