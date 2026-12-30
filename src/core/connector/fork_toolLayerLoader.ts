import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { compileFunction } from "node:vm";
import { z } from "zod";
import { ToolLayerRefused } from "./fork_toolLayer";
import {
  ASK_FILE,
  HOST_FILE,
  HOST_MODULE,
  LAYER_FILE,
  layerFile,
  STATUS_FILE,
  type ToolLayerAsk,
  type ToolLayerHost,
  type ToolLayerStatus,
  toolLayerDir,
} from "./fork_toolLayerFiles";

/**
 * Fork: the running app's side of reloading the connector's tools
 * (docs/connector.md, "Reloading the tools"). `scripts/fork_tool-layer.ts`
 * builds the tools from a checkout into one file and leaves an ask beside
 * it; this reads the ask, tries the layer and puts it in place, then writes
 * what it did where the command reads it.
 *
 * The app's data folder is the door, and an ask needs no key of its own:
 * that folder already holds what the app trusts as its own, `connector.json`
 * with what every program may do, its record and its saved sign-ins.
 *
 * A layer is handed to one run of the app. The next run starts on the
 * build's own tools and clears what the last one was handed, so an old
 * layer never stands in front of a newer build's tools.
 */

/** Where a layer is put in place: the connector, which keeps its record and reach. */
export type ToolLayerSeat = {
  /**
   * Puts what a layer's file exports in place for every call that starts
   * after it. One that cannot serve throws and changes nothing.
   */
  use(layer: unknown): void;
  /** Puts the build's own tools back. */
  own(): void;
  /** The names serving now. */
  names(): string[];
};

export type ToolLayerLoaderOptions = {
  dataDir: string;
  seat: ToolLayerSeat;
  /** The modules a layer takes from the app (`TOOL_LAYER_SHARES`). */
  shares: Readonly<Record<string, object>>;
  now?: () => number;
  /** Milliseconds between looks for an ask; `false` looks only when `check` is called. */
  every?: number | false;
};

export type ToolLayerLoader = {
  /** This run's name, which an ask must carry. */
  run: string;
  /** Reads an ask that arrived since the last look and answers it; one look at a time. */
  check(): Promise<void>;
  stop(): void;
};

const LOOK_EVERY_MS = 1000;

const named = z.object({ id: z.string().min(1), run: z.string() });
const askSchema: z.ZodType<ToolLayerAsk> = z.union([
  named.extend({ off: z.literal(true) }),
  named.extend({
    file: z.string().regex(LAYER_FILE),
    sha256: z.string(),
    takes: z.record(z.string(), z.array(z.string())),
  }),
]);

/** One version of a file as the system tells it, so a look costs one stat while nothing changed. */
async function versionOf(file: string): Promise<string | undefined> {
  try {
    const { ino, size, mtimeNs } = await stat(file, { bigint: true });
    return `${ino}/${size}/${mtimeNs}`;
  } catch {
    return undefined;
  }
}

/** The source commit a packaged build names beside its code; a run from source names none. */
async function buildCommit(): Promise<string | undefined> {
  try {
    const map = JSON.parse(await readFile(join(process.resourcesPath, "self-map.json"), "utf8"));
    return typeof map?.commit === "string" ? map.commit : undefined;
  } catch {
    return undefined;
  }
}

function wordsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const failedAs = (error: unknown, code: string): boolean =>
  error instanceof Error && "code" in error && error.code === code;

/** Makes one folder inside a folder that is there; never the folders above it. */
async function folder(path: string): Promise<void> {
  try {
    await mkdir(path, { mode: 0o700 });
  } catch (error) {
    if (!failedAs(error, "EEXIST")) throw error;
  }
}

export function startToolLayerLoader(options: ToolLayerLoaderOptions): ToolLayerLoader {
  const { seat, shares } = options;
  const now = options.now ?? Date.now;
  const dir = toolLayerDir(options.dataDir);
  const askFile = join(dir, ASK_FILE);
  const run = randomUUID();
  let serving = "own";
  let seen: string | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = (): void => {
    if (timer) clearInterval(timer);
    timer = undefined;
  };

  const write = async (name: string, value: unknown): Promise<void> => {
    const file = join(dir, name);
    const partial = `${file}.${process.pid}.partial`;
    await writeFile(partial, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
    // One rename, so the command never reads half a file.
    await rename(partial, file);
  };

  const say = (
    answer: Pick<ToolLayerStatus, "state"> & Partial<Pick<ToolLayerStatus, "ask" | "why">>,
    before: readonly string[],
  ): Promise<void> => {
    const tools = seat.names();
    return write(STATUS_FILE, {
      run,
      ...(answer.ask ? { ask: answer.ask } : {}),
      state: answer.state,
      serving,
      ...(answer.why ? { why: answer.why } : {}),
      tools,
      added: tools.filter((one) => !before.includes(one)),
      removed: before.filter((one) => !tools.includes(one)),
      at: new Date(now()).toISOString(),
    } satisfies ToolLayerStatus);
  };

  /** A module the layer's code asks for: one the app shares, or one of Node's own. */
  const take = (id: string): object => {
    if (id.startsWith(HOST_MODULE)) {
      const key = id.slice(HOST_MODULE.length);
      const shared = Object.hasOwn(shares, key) ? shares[key] : undefined;
      if (shared) return shared;
      throw new ToolLayerRefused(
        // i18n-exempt: read by the developer who ran the command, in English
        `The running app shares no ${key} with its tools, so a tool that imports it loads only after a restart into a build that does`,
      );
    }
    const builtin = id.startsWith("node:") ? process.getBuiltinModule(id) : undefined;
    if (builtin) return builtin;
    // i18n-exempt: read by the developer who ran the command, in English
    throw new ToolLayerRefused(`The layer asks for ${id}, which is neither shared nor Node's own`);
  };

  /** What a layer's file exports, once its bytes and the names it takes are checked. */
  const load = async (ask: Extract<ToolLayerAsk, { file: string }>): Promise<unknown> => {
    const code = await readFile(join(dir, ask.file));
    const sha256 = createHash("sha256").update(code).digest("hex");
    if (sha256 !== ask.sha256 || ask.file !== layerFile(sha256))
      throw new ToolLayerRefused(
        // i18n-exempt: read by the developer who ran the command, in English
        `${ask.file} is not the file the ask was made for: it was cut short or changed`,
      );
    // A name the running build's module lacks would read as undefined deep inside a tool; say it here.
    for (const [key, names] of Object.entries(ask.takes)) {
      const shared = take(`${HOST_MODULE}${key}`);
      for (const name of names)
        if (name !== "*" && !(name in shared))
          throw new ToolLayerRefused(
            // i18n-exempt: read by the developer who ran the command, in English
            `${key} in the running app has no ${name}, so that part of the change loads only after a restart into a build that has it`,
          );
    }
    const module: { exports: unknown } = { exports: {} };
    compileFunction(code.toString("utf8"), ["require", "module", "exports"], {
      filename: join(dir, ask.file),
    })(take, module, module.exports);
    return module.exports;
  };

  const answer = async (ask: ToolLayerAsk): Promise<void> => {
    const before = seat.names();
    try {
      if (ask.run !== run)
        throw new ToolLayerRefused(
          // i18n-exempt: read by the developer who ran the command, in English
          "That ask was made for another run of the app; run the command again",
        );
      if ("off" in ask) {
        seat.own();
        serving = "own";
        await say({ state: "own", ask: ask.id }, before);
        return;
      }
      seat.use(await load(ask));
      serving = ask.sha256;
      await say({ state: "loaded", ask: ask.id }, before);
      for (const name of await readdir(dir))
        if (LAYER_FILE.test(name) && name !== ask.file) await rm(join(dir, name), { force: true });
    } catch (error) {
      console.warn("[connector] a handed tool layer was refused", error);
      await say({ state: "refused", why: wordsOf(error), ask: ask.id }, before);
    }
  };

  const look = async (): Promise<void> => {
    const version = await versionOf(askFile);
    if (version === undefined && (await versionOf(dir)) === undefined) {
      // Its folder is gone, so no command can ask this run anything more.
      stop();
      return;
    }
    if (version === seen) return;
    seen = version;
    if (version === undefined) return;
    let read: unknown;
    try {
      read = JSON.parse(await readFile(askFile, "utf8"));
    } catch (error) {
      await say(
        // i18n-exempt: read by the developer who ran the command, in English
        { state: "refused", why: `ask.json could not be read: ${wordsOf(error)}` },
        seat.names(),
      );
      return;
    }
    const ask = askSchema.safeParse(read);
    if (ask.success) {
      await answer(ask.data);
      return;
    }
    // An ask with a name still gets its answer, so the command that wrote it is not left waiting.
    const id = named.pick({ id: true }).safeParse(read);
    await say(
      {
        state: "refused",
        // i18n-exempt: read by the developer who ran the command, in English
        why: `ask.json is not an ask: ${ask.error.issues.map((issue) => `${issue.path.join(".") || "it"} ${issue.message}`).join("; ")}`,
        ...(id.success ? { ask: id.data.id } : {}),
      },
      seat.names(),
    );
  };

  const prepare = async (): Promise<void> => {
    // The data folder itself is the app's to make: one that is gone is never made again here.
    await folder(dirname(dir));
    await folder(dir);
    // What an earlier run was handed is not this run's: it starts on the build's own tools.
    for (const name of await readdir(dir))
      if (name === ASK_FILE || LAYER_FILE.test(name)) await rm(join(dir, name), { force: true });
    const commit = await buildCommit();
    await write(HOST_FILE, {
      run,
      pid: process.pid,
      startedAt: new Date(now()).toISOString(),
      ...(commit ? { commit } : {}),
      shares: Object.keys(shares).sort(),
    } satisfies ToolLayerHost);
    await say({ state: "own" }, seat.names());
  };

  // Each look waits for the one before it, the folder's preparation first, so two asks are never answered at once.
  let last: Promise<void> = prepare().catch((error) => {
    stop();
    // A data folder that is gone has no app left to serve; anything else is worth a line. The build's own tools serve either way.
    if (!failedAs(error, "ENOENT"))
      console.warn(
        "[connector] reloading the tools is off: its folder could not be prepared",
        error,
      );
  });
  const check = (): Promise<void> => {
    const next = last.then(look);
    last = next.catch((error) => {
      console.warn("[connector] the tool layer's ask could not be answered", error);
    });
    return next;
  };

  const every = options.every ?? LOOK_EVERY_MS;
  let looking = false;
  const looked = () => {
    looking = false;
  };
  if (every !== false) {
    timer = setInterval(() => {
      // A look still running finds what this tick would: none waits behind it.
      if (looking) return;
      looking = true;
      // A look that failed is logged where `check` chains it.
      void check().then(looked, looked);
    }, every);
    // The look never keeps the app open on its own.
    timer.unref();
  }
  return { run, check, stop };
}
