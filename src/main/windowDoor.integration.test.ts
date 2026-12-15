import { type ChildProcess, execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { AxiChannel } from "@core/axi/channel";
import { CREW_REFUSED } from "@core/axi/commandDoor";
import { forkChildProcess } from "@core/sql/forkChildProcess";
import type { CommandRelayAnswer, CommandRelayOp } from "@shared/commandRelay";
import { LOCAL_DOOR_FILES } from "@shared/connection";
import type { WindowRunAsk } from "@shared/windowRun";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bundleAxiProcess } from "../../tests/helpers/axiProcessBundle";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { WindowDoor } from "./windowDoor";

vi.setConfig({ testTimeout: 30_000 });

/**
 * The captain's goal for part door-everywhere (FORK-435): a Mac whose window
 * controls a first mate elsewhere opens a door of its own, which the
 * unchanged launcher enters. These run the real launcher (`sh` and the
 * system's curl), the door's pinned TLS, the command process bundled as the
 * app builds it and the real process table; the page that answers a window
 * run and the first mate that answers a relayed operation are stand-ins.
 */

const BIN_DIR = resolve(__dirname, "../../resources/axi-bin");
const COMMAND = "infinitary-axi";

let entry: string;
let channel: AxiChannel;

beforeAll(async () => {
  entry = await bundleAxiProcess();
  channel = await AxiChannel.open({
    spawner: forkChildProcess(entry),
    binDir: BIN_DIR,
    version: "0.0.0-test",
    keysDir: join(scratchDir("infinitary-window-door-keys-"), "keys"),
  });
}, 60_000);

afterAll(() => channel?.close());

type Stand = {
  data: string;
  asked: WindowRunAsk[];
  relayed: { op: CommandRelayOp; input: Record<string, unknown> }[];
  open: boolean;
  workRun: number | null;
  appPid: number;
  answer: CommandRelayAnswer;
  door: WindowDoor;
};

/** A door in a folder of its own, with a page that answers a run and a first mate that answers a relay. */
async function standUp(appPid = 2 ** 22 - 1): Promise<Stand> {
  const data = scratchDir("infinitary-window-door-");
  const stand: Stand = {
    data,
    asked: [],
    relayed: [],
    open: true,
    workRun: null,
    appPid,
    answer: { ok: true, data: { value: { echoed: true } } },
    door: undefined as never,
  };
  stand.door = await WindowDoor.open({
    dir: join(data, "local-door"),
    channel,
    windowRuns: async (ask) => {
      stand.asked.push(ask);
      return ask.kind === "list"
        ? { commands: [{ id: "cards.done", label: "Done" }] }
        : { ran: true, message: "ran" };
    },
    relay: async (op, input) => {
      stand.relayed.push({ op, input });
      return stand.answer;
    },
    windowOpen: () => stand.open,
    workRun: () => stand.workRun,
    appPid: stand.appPid,
  });
  return stand;
}

/** The command as a person's own shell runs it, from this test's own process. */
function run(
  stand: Stand,
  args: string[],
  from: { parent?: ChildProcess } = {},
): Promise<{ stdout: string; exitCode: number }> {
  const env = {
    PATH: process.env.PATH ?? "",
    HOME: scratchDir("infinitary-window-door-home-"),
    INFINITARY_DATA: stand.data,
  };
  if (from.parent) return Promise.reject(new Error("use underWorkRun"));
  return new Promise((done) => {
    execFile(
      "/bin/sh",
      ["-c", `'${join(BIN_DIR, COMMAND)}' "$@"`, "sh", ...args],
      { env },
      (error, stdout) =>
        done({ stdout, exitCode: error ? Number((error as { code?: number }).code ?? 1) : 0 }),
    );
  });
}

/** The command run by a program of a process that stands for the crew's: it holds the run its pid names. */
function underProcess(
  stand: Stand,
  args: string[],
): Promise<{ stdout: string; exitCode: number; parent: ChildProcess }> {
  const parent = spawn("/bin/sh", ["-c", `'${join(BIN_DIR, COMMAND)}' "$@"`, "sh", ...args], {
    env: {
      PATH: process.env.PATH ?? "",
      HOME: scratchDir("infinitary-window-door-home-"),
      INFINITARY_DATA: stand.data,
    },
  });
  stand.workRun = parent.pid ?? null;
  let stdout = "";
  parent.stdout.on("data", (chunk) => {
    stdout += String(chunk);
  });
  return new Promise((done) =>
    parent.on("close", (code) => done({ stdout, exitCode: code ?? 1, parent })),
  );
}

describe("the window's own door: its files", () => {
  // FORK-435 door-everywhere (1): the folder 0700, its files 0600, emptied at start, removed at quit.
  it("opens the three files at 0600 in a 0700 folder, empties a stale one, and removes it at close", async () => {
    const data = scratchDir("infinitary-window-door-files-");
    const dir = join(data, "local-door");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "stale-key"), "left by a killed run\n");
    const door = await WindowDoor.open({
      dir,
      channel,
      windowRuns: async () => ({ ran: true, message: "ran" }),
      relay: async () => ({ ok: true, data: {} }),
      windowOpen: () => true,
    });
    expect(readdirSync(dir).sort()).toEqual(
      [LOCAL_DOOR_FILES.address, LOCAL_DOOR_FILES.key, LOCAL_DOOR_FILES.pin].sort(),
    );
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    for (const name of readdirSync(dir)) expect(statSync(join(dir, name)).mode & 0o777).toBe(0o600);
    door.close();
    expect(existsSync(dir)).toBe(false);
  });

  it("makes a new key each time it opens", async () => {
    const first = await standUp();
    const key = await import("node:fs").then((fs) =>
      fs.readFileSync(join(first.data, "local-door", LOCAL_DOOR_FILES.key), "utf8"),
    );
    first.door.close();
    const again = await WindowDoor.open({
      dir: join(first.data, "local-door"),
      channel,
      windowRuns: async () => ({ ran: true, message: "ran" }),
      relay: async () => ({ ok: true, data: {} }),
      windowOpen: () => true,
    });
    const next = await import("node:fs").then((fs) =>
      fs.readFileSync(join(first.data, "local-door", LOCAL_DOOR_FILES.key), "utf8"),
    );
    expect(next).not.toBe(key);
    again.close();
  });
});

describe("the window's own door: a window verb for this computer", () => {
  // door-everywhere (2): this window's own program answers, with no trip to the first mate.
  it("runs a command in this window and sends nothing to the first mate", async () => {
    const stand = await standUp();
    const answered = await run(stand, ["window", "run", "cards.done", "--front"]);
    expect(answered.exitCode).toBe(0);
    expect(answered.stdout).toContain("ran");
    expect(stand.asked).toEqual([{ kind: "run", command: "cards.done", front: true }]);
    expect(stand.relayed).toEqual([]);
    stand.door.close();
  });

  it("asks the browser page it serves, still with no trip to the first mate", async () => {
    const stand = await standUp();
    const answered = await run(stand, ["window", "run", "cards.done", "--on", "browser"]);
    expect(answered.exitCode).toBe(0);
    expect(stand.asked).toEqual([{ kind: "run", command: "cards.done", screen: "browser" }]);
    expect(stand.relayed).toEqual([]);
    stand.door.close();
  });

  it("lists this window's commands locally", async () => {
    const stand = await standUp();
    const answered = await run(stand, ["window", "commands", "--json"]);
    expect(answered.exitCode).toBe(0);
    expect(answered.stdout).toContain("cards.done");
    expect(stand.asked).toEqual([{ kind: "list" }]);
    expect(stand.relayed).toEqual([]);
    stand.door.close();
  });

  it("refuses an unknown id before the window hears it, with exit 2", async () => {
    const stand = await standUp();
    const answered = await run(stand, ["window", "run", "cards.no-such-command"]);
    expect(answered.exitCode).toBe(2);
    expect(stand.asked).toEqual([]);
    stand.door.close();
  });
});

describe("the window's own door: every other verb", () => {
  // door-everywhere (3): sent to the first mate over the window's connection.
  it("sends another screen's run to the first mate, which resolves the screen", async () => {
    const stand = await standUp();
    stand.answer = { ok: true, data: { value: { ran: true, message: "ran" } } };
    const answered = await run(stand, ["window", "run", "cards.done", "--on", "iphone"]);
    expect(answered.exitCode).toBe(0);
    expect(stand.asked).toEqual([]);
    expect(stand.relayed).toEqual([
      {
        op: "captain.request",
        input: { channel: "inf:window:run", args: ["cards.done", false, "iphone"] },
      },
    ]);
    stand.door.close();
  });

  it("prints what the first mate answered for a request of the contract", async () => {
    const stand = await standUp();
    stand.answer = { ok: true, data: { value: { echoed: true } } };
    const answered = await run(stand, ["api", "inf:cards:list", "--json"]);
    expect(stand.relayed[0]?.op).toBe("captain.request");
    expect(stand.relayed[0]?.input).toMatchObject({ channel: "inf:cards:list" });
    expect(answered.stdout).toContain("echoed");
    stand.door.close();
  });

  it("prints the first mate's refusal as the command's own, with exit 1, and its invalid asks with exit 2", async () => {
    const stand = await standUp();
    stand.answer = {
      ok: false,
      invalid: false,
      text: "inf:secrets:use is answered only in the window.",
    };
    const refused = await run(stand, ["api", "inf:cards:list"]);
    expect(refused.exitCode).toBe(1);
    expect(refused.stdout).toContain("answered only in the window");
    stand.answer = { ok: false, invalid: true, text: "inf:cards:list takes 0 arguments, 1 given" };
    const invalid = await run(stand, ["api", "inf:cards:list"]);
    expect(invalid.exitCode).toBe(2);
    stand.door.close();
  });

  it("sends a note to the first mate's inbox and an MCP line to its connector", async () => {
    const stand = await standUp();
    stand.answer = { ok: true, data: { id: "evt-1", recorded: true, rules: 0 } };
    const noted = await run(stand, ["note", "from the macbook", "--json"]);
    expect(noted.exitCode).toBe(0);
    expect(stand.relayed[0]).toMatchObject({
      op: "inbox.note",
      input: { text: "from the macbook" },
    });
    stand.answer = { ok: true, data: { line: '{"jsonrpc":"2.0","id":1,"result":{}}' } };
    const mcp = await run(stand, [
      "mcp-call",
      "chatbot",
      '{"jsonrpc":"2.0","id":1,"method":"ping"}',
    ]);
    expect(stand.relayed.at(-1)).toMatchObject({
      op: "captain.connector",
      input: { service: "chatbot" },
    });
    expect(mcp.stdout).toContain("jsonrpc");
    stand.door.close();
  });

  it("lists only the requests a window may ask, reading the contract here", async () => {
    const stand = await standUp();
    const listed = await run(stand, ["api", "list", "--json", "--limit", "500"]);
    expect(listed.exitCode).toBe(0);
    expect(stand.relayed).toEqual([]);
    expect(listed.stdout).toContain("inf:cards:list");
    // Asked only of the computer that runs the first mate.
    expect(listed.stdout).not.toContain("inf:own-window:here");
    stand.door.close();
  });
});

describe("the window's own door: no window, and the crew", () => {
  // door-everywhere (5)
  it("says Infinitary is not open on this computer while no window is open", async () => {
    const stand = await standUp();
    stand.open = false;
    const answered = await run(stand, ["window", "run", "cards.done"]);
    expect(answered.exitCode).toBe(1);
    expect(answered.stdout).toContain("Infinitary is not open on this computer.");
    expect(stand.asked).toEqual([]);
    expect(stand.relayed).toEqual([]);
    stand.door.close();
  });

  // door-everywhere (4): the work run's programs, where a computer's crewmates run
  it("refuses a program the computer's work run started, and sends nothing", async () => {
    const stand = await standUp();
    const answered = await underProcess(stand, ["window", "run", "cards.done"]);
    expect(answered.exitCode).toBe(1);
    expect(answered.stdout).toContain(CREW_REFUSED);
    expect(stand.asked).toEqual([]);
    expect(stand.relayed).toEqual([]);
    stand.door.close();
  });

  it("refuses a program this app started", async () => {
    const stand = await standUp();
    // The app's own process is the one holding the connection's other end.
    stand.workRun = null;
    const parent = spawn("/bin/sh", ["-c", "sleep 30"]);
    const door = await WindowDoor.open({
      dir: join(stand.data, "local-door"),
      channel,
      windowRuns: async () => ({ ran: true, message: "ran" }),
      relay: async () => ({ ok: true, data: {} }),
      windowOpen: () => true,
      appPid: process.pid,
    });
    const answered = await run(stand, ["window", "run", "cards.done"]);
    expect(answered.stdout).toContain(CREW_REFUSED);
    door.close();
    parent.kill();
    stand.door.close();
  });

  it("admits a program neither the app nor the work run started", async () => {
    const stand = await standUp();
    stand.workRun = 2 ** 22 - 2;
    const answered = await run(stand, ["window", "run", "cards.done"]);
    expect(answered.exitCode).toBe(0);
    stand.door.close();
  });
});

const timings = process.env.WINDOW_DOOR_TIMINGS;
describe("the window's own door: how long a window run takes", () => {
  // door-everywhere (6): the median and slowest of 50 runs through the launcher, curl and a command process.
  it.skipIf(!timings)(
    "times 50 window run calls through the door",
    async () => {
      const stand = await standUp();
      const ms: number[] = [];
      for (let i = 0; i < 50; i += 1) {
        const started = performance.now();
        const answered = await run(stand, ["window", "run", "cards.done"]);
        ms.push(performance.now() - started);
        expect(answered.exitCode).toBe(0);
      }
      ms.sort((a, b) => a - b);
      const report = {
        calls: ms.length,
        medianMs: Math.round(((ms[24] ?? 0) + (ms[25] ?? 0)) / 2),
        slowestMs: Math.round(ms.at(-1) ?? 0),
        fastestMs: Math.round(ms[0] ?? 0),
      };
      writeFileSync(timings as string, `${JSON.stringify(report)}\n`);
      stand.door.close();
    },
    120_000,
  );
});
