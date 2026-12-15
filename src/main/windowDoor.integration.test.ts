import { type ChildProcess, execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { AxiChannel } from "@core/axi/channel";
import { INBOX_OFF_WORDS } from "@core/axi/commandDoor";
import { openLocalDoor, readLocalDoor } from "@core/connection/localDoor";
import { createKeyIdentity } from "@core/devices/identity";
import { firstMateAnswers } from "@core/homeMove/arriving";
import { forkChildProcess } from "@core/sql/forkChildProcess";
import {
  COMMAND_RELAY_WORDS,
  type CommandRelayAnswer,
  type CommandRelayOp,
} from "@shared/commandRelay";
import { LOCAL_DOOR_FILES } from "@shared/connection";
import type { WindowRunAsk } from "@shared/windowRun";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bundleAxiProcess } from "../../tests/helpers/axiProcessBundle";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { WINDOW_CREW_REFUSED, WindowDoor } from "./windowDoor";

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
  /** The process group a crewmate shell left, as the work run kept it. */
  group: number | null;
  /** The switch as the first mate last said it; null before it said. */
  on: boolean | null;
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
    group: null,
    on: true,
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
    shells: () => (group) =>
      group === stand.group ? { owner: "a-task", shellEnded: true } : undefined,
    commandOn: () => stand.on,
    appPid: stand.appPid,
  });
  return stand;
}

/** The command as a person's own shell runs it, from this test's own process. */
function run(stand: Stand, args: string[]): Promise<{ stdout: string; exitCode: number }> {
  const env = {
    PATH: process.env.PATH ?? "",
    HOME: scratchDir("infinitary-window-door-home-"),
    INFINITARY_DATA: stand.data,
  };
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
  it("opens its files at 0600 in a 0700 folder, empties a stale one, and removes it at close", async () => {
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
      commandOn: () => true,
    });
    expect(readdirSync(dir).sort()).toEqual(
      [
        LOCAL_DOOR_FILES.address,
        LOCAL_DOOR_FILES.key,
        LOCAL_DOOR_FILES.pin,
        LOCAL_DOOR_FILES.window,
      ].sort(),
    );
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    for (const name of readdirSync(dir)) expect(statSync(join(dir, name)).mode & 0o777).toBe(0o600);
    door.close();
    expect(existsSync(dir)).toBe(false);
  });

  // Take over and moving the first mate here ask this folder whether a first mate runs there:
  // an open window door must answer no, and a first mate's door yes.
  it("does not answer as a first mate while open, and a first mate's door written after it does", async () => {
    const stand = await standUp();
    const dir = join(stand.data, "local-door");
    expect(await firstMateAnswers(dir)).toBe(false);
    stand.door.close();

    const server = createServer((socket) => socket.destroy());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const first = openLocalDoor(
      dir,
      `127.0.0.1:${(server.address() as { port: number }).port}`,
      createKeyIdentity("a first mate").cert,
    );
    expect(await firstMateAnswers(dir)).toBe(true);
    first.close();
    server.close();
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
      commandOn: () => true,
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
    expect(answered.stdout).toContain(WINDOW_CREW_REFUSED);
    expect(stand.asked).toEqual([]);
    expect(stand.relayed).toEqual([]);
    stand.door.close();
  });

  it("refuses a program this app started", async () => {
    // The test's own process holds the connection's other end through the launcher's child.
    const stand = await standUp(process.pid);
    const answered = await run(stand, ["window", "run", "cards.done"]);
    expect(answered.stdout).toContain(WINDOW_CREW_REFUSED);
    expect(stand.asked).toEqual([]);
    stand.door.close();
  });

  // door-everywhere (4): a program a crewmate's shell left running, whose shell is gone and whose parent is the system's.
  it("refuses a program a crewmate's shell left running in its group after the shell ended", async () => {
    const stand = await standUp();
    const out = join(stand.data, "left-running.out");
    const shell = spawn(
      "/bin/sh",
      ["-c", `('${join(BIN_DIR, COMMAND)}' window run cards.done > '${out}' 2>&1 &) ; exit 0`],
      {
        detached: true,
        env: {
          PATH: process.env.PATH ?? "",
          HOME: scratchDir("infinitary-window-door-home-"),
          INFINITARY_DATA: stand.data,
        },
      },
    );
    stand.group = shell.pid ?? null;
    await vi.waitFor(() => expect(existsSync(out) && readFileSync(out, "utf8")).toContain("crew"), {
      timeout: 15_000,
    });
    expect(readFileSync(out, "utf8")).toContain(WINDOW_CREW_REFUSED);
    expect(stand.asked).toEqual([]);
    stand.door.close();
  });

  // Let the crew run it (the first mate's door): the launcher only marks a shell that carries a
  // task's key, and a program in no known group, such as one started under setsid or tmux, is
  // caught by the mark alone.
  it("refuses a request from a shell that carries a task's key, even from a program in no known group", async () => {
    const stand = await standUp();
    const answered = await new Promise<{ stdout: string; exitCode: number }>((done) => {
      execFile(
        "/bin/sh",
        ["-c", `'${join(BIN_DIR, COMMAND)}' window run cards.done`],
        {
          env: {
            PATH: process.env.PATH ?? "",
            HOME: scratchDir("infinitary-window-door-home-"),
            INFINITARY_DATA: stand.data,
            INFINITARY_AXI_KEY: "a-task-key",
            INFINITARY_AXI_ADDRESS: "127.0.0.1:1",
          },
        },
        (error, stdout) =>
          done({ stdout, exitCode: error ? Number((error as { code?: number }).code ?? 1) : 0 }),
      );
    });
    expect(answered.exitCode).toBe(1);
    expect(answered.stdout).toContain(WINDOW_CREW_REFUSED);
    expect(stand.asked).toEqual([]);
    expect(stand.relayed).toEqual([]);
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

describe("the window's own door: the command's switch", () => {
  // The switch in Settings, Integrations, is the command's: off, every verb is refused (docs/axi-commands.md).
  it("refuses a window command and a note while the switch is off, says the first mate was not reached while it is not yet heard, and sends nothing", async () => {
    const stand = await standUp();
    stand.on = false;
    const ran = await run(stand, ["window", "run", "cards.done"]);
    expect(ran.exitCode).toBe(1);
    expect(ran.stdout).toContain(INBOX_OFF_WORDS);
    const noted = await run(stand, ["note", "hello"]);
    expect(noted.exitCode).toBe(1);
    expect(stand.asked).toEqual([]);
    expect(stand.relayed).toEqual([]);
    stand.on = null;
    const unheard = await run(stand, ["window", "run", "cards.done"]);
    expect(unheard.exitCode).toBe(1);
    expect(unheard.stdout).toContain(COMMAND_RELAY_WORDS.noFirstMate);
    expect(unheard.stdout).not.toContain(INBOX_OFF_WORDS);
    stand.on = true;
    expect((await run(stand, ["window", "run", "cards.done"])).exitCode).toBe(0);
    stand.door.close();
  });
});

describe("the window's own door: the folder it shares with a first mate's door", () => {
  // A window's door must never read as a first mate (Take over and moving the first mate here ask the folder).
  it("marks its folder as a window's, which a first mate's door does not", async () => {
    const stand = await standUp();
    const dir = join(stand.data, "local-door");
    expect(readLocalDoor(dir)?.window).toBe(true);
    stand.door.close();
    const first = openLocalDoor(dir, "127.0.0.1:1", createKeyIdentity("a first mate").cert);
    expect(readLocalDoor(dir)?.window).toBe(false);
    first.close();
  });

  it("leaves the files of a door that opened there since, when it closes", async () => {
    const stand = await standUp();
    const dir = join(stand.data, "local-door");
    const first = openLocalDoor(dir, "127.0.0.1:1", createKeyIdentity("a first mate").cert);
    const key = readFileSync(join(dir, LOCAL_DOOR_FILES.key), "utf8");
    stand.door.close();
    expect(readFileSync(join(dir, LOCAL_DOOR_FILES.key), "utf8")).toBe(key);
    first.close();
    expect(existsSync(dir)).toBe(false);
  });
});
