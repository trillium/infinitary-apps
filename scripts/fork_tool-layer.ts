#!/usr/bin/env node
/**
 * Reloads the connector's tools in a running Infinitary from this checkout,
 * with no restart (docs/connector.md, "Reloading the tools").
 *
 *   node scripts/fork_tool-layer.ts            build the tools here and hand them to the running app
 *   node scripts/fork_tool-layer.ts --off      back to the tools the app was built with
 *   node scripts/fork_tool-layer.ts --status   what the app serves now, changing nothing
 *
 *   --data-dir <folder>   the app's data folder; this computer's own Infinitary when absent
 *   --root <checkout>     the checkout to build from; this one when absent
 *   --wait <seconds>      how long to wait for the app's answer; 15 when absent
 *
 * It prints one JSON object: the app's own answer (`state`, `serving`,
 * `tools`, `added`, `removed`, `why`) and, for a build, the layer it made.
 * `not_loaded` names the files of the change the app keeps its own copy of,
 * whose edits wait for a restart.
 *
 * Exit status: 0 the app did as asked, 1 it refused or the build was refused,
 * 2 bad usage, 3 no running app answered.
 */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  ASK_FILE,
  HOST_FILE,
  STATUS_FILE,
  type ToolLayerAsk,
  type ToolLayerHost,
  type ToolLayerStatus,
  toolLayerDir,
} from "../src/core/connector/fork_toolLayerFiles.ts";
import { RELEASE_USER_DATA_FOLDER } from "../src/shared/userDataFolders.ts";
import { buildToolLayer, ToolLayerBuildRefused } from "./fork_tool-layer-build.ts";

const USAGE =
  "usage: node scripts/fork_tool-layer.ts [--off | --status] [--data-dir <folder>] [--root <checkout>] [--wait <seconds>]";

/** The folder the installed app keeps its data in, as Electron names it on each system. */
function ownDataDir(): string {
  if (process.platform === "darwin")
    return join(homedir(), "Library", "Application Support", RELEASE_USER_DATA_FOLDER);
  if (process.platform === "win32")
    return join(
      process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"),
      RELEASE_USER_DATA_FOLDER,
    );
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), RELEASE_USER_DATA_FOLDER);
}

function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Another user's process answers EPERM, and is running.
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

function leave(status: number, answer: Record<string, unknown>): never {
  console.log(JSON.stringify(answer, null, 2));
  process.exit(status);
}

const args = process.argv.slice(2);
let mode: "load" | "off" | "status" = "load";
let dataDir = ownDataDir();
let root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let waitSeconds = 15;
for (let at = 0; at < args.length; at += 1) {
  const arg = args[at];
  const value = () => {
    at += 1;
    const next = args[at];
    if (next === undefined) {
      console.error(`${arg} needs a value\n${USAGE}`);
      process.exit(2);
    }
    return next;
  };
  if (arg === "--off") mode = "off";
  else if (arg === "--status") mode = "status";
  else if (arg === "--data-dir") dataDir = resolve(value());
  else if (arg === "--root") root = resolve(value());
  else if (arg === "--wait") waitSeconds = Number(value());
  else {
    console.error(`${arg} is not an option\n${USAGE}`);
    process.exit(2);
  }
}
if (!Number.isFinite(waitSeconds) || waitSeconds <= 0) {
  console.error(`--wait needs a number of seconds\n${USAGE}`);
  process.exit(2);
}

const dir = toolLayerDir(dataDir);
const host = readJson<ToolLayerHost>(join(dir, HOST_FILE));
if (!host)
  leave(3, {
    state: "no-app",
    why: `No Infinitary that reloads its tools has started on ${dataDir}: ${join(dir, HOST_FILE)} is missing. The app writes it when it starts, so this needs one start of a build that carries the reload.`,
  });
if (!alive(host.pid))
  leave(3, {
    state: "no-app",
    why: `The Infinitary that last started on ${dataDir} (process ${host.pid}) is not running. Start it and run this again.`,
  });

if (mode === "status")
  leave(0, { ...readJson<ToolLayerStatus>(join(dir, STATUS_FILE)), app: host });

/** The files of the change the running build keeps its own copy of, when its commit is known here. */
async function notLoaded(taken: readonly string[]): Promise<string[] | undefined> {
  const paths = taken.filter((key) => existsSync(join(root, key)));
  if (!host?.commit || paths.length === 0) return undefined;
  try {
    const { stdout } = await promisify(execFile)(
      "git",
      ["-C", root, "diff", "--name-only", host.commit, "--", ...paths],
      { maxBuffer: 16 * 1024 * 1024 },
    );
    return stdout.split("\n").filter((line) => line !== "");
  } catch {
    // A checkout that lacks the running build's commit cannot say which files differ from it.
    return undefined;
  }
}

const id = randomUUID();
let ask: ToolLayerAsk;
let layer: Record<string, unknown> | undefined;
if (mode === "off") ask = { id, run: host.run, off: true };
else {
  let built: Awaited<ReturnType<typeof buildToolLayer>>;
  try {
    built = await buildToolLayer({ root, shares: host.shares });
  } catch (error) {
    if (!(error instanceof ToolLayerBuildRefused)) throw error;
    leave(1, { state: "not-built", why: error.problems });
  }
  writeFileSync(join(dir, built.file), built.code, { mode: 0o600 });
  ask = { id, run: host.run, file: built.file, sha256: built.sha256, takes: built.takes };
  const stale = await notLoaded(Object.keys(built.takes));
  layer = {
    sha256: built.sha256,
    files: built.files,
    copied: built.copied,
    ...(stale && stale.length > 0 ? { not_loaded: stale } : {}),
  };
}
const partial = join(dir, `${ASK_FILE}.${process.pid}.partial`);
writeFileSync(partial, `${JSON.stringify(ask)}\n`, { mode: 0o600 });
// One rename, so the app never reads half an ask.
renameSync(partial, join(dir, ASK_FILE));

const deadline = Date.now() + waitSeconds * 1000;
for (;;) {
  const status = readJson<ToolLayerStatus>(join(dir, STATUS_FILE));
  if (status?.ask === id)
    leave(status.state === "refused" ? 1 : 0, { ...status, ...(layer ? { layer } : {}) });
  if (Date.now() >= deadline)
    leave(3, {
      state: "no-answer",
      why: `The app (process ${host.pid}) did not answer within ${waitSeconds} seconds. Nothing says it loaded the layer; read ${join(dir, STATUS_FILE)} or run this again.`,
      ...(layer ? { layer } : {}),
    });
  await new Promise((done) => setTimeout(done, 100));
}
