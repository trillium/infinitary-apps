import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { HostChildProcess } from "../host";
import { AxiChannel, SPARE_IDLE_MS } from "./channel";

/**
 * The spare command process of the captain's door: none runs until the
 * first window command, one is used once per command and the next starts
 * once that command has answered, it stops after ten idle minutes and at quit, and one that died
 * is never handed a command.
 */
type Child = HostChildProcess & { id: number; killed: boolean; ran: string[]; die: () => void };

function spawner() {
  const children: Child[] = [];
  // While set, a command's process holds its answer back until `release` runs.
  const hold = { on: false, release: [] as (() => void)[] };
  return {
    children,
    hold,
    spawner: {
      spawn: (): HostChildProcess => {
        let messageListener: (message: unknown) => void = () => {};
        // Additive, as the app's own spawner is: every listener hears the exit.
        const exitListeners: ((code: number | null) => void)[] = [];
        const child: Child = {
          id: children.length + 1,
          killed: false,
          ran: [],
          pid: children.length + 100,
          postMessage: (message) => {
            const run = message as { type: string; argv: string[] };
            if (run.type !== "run") return;
            child.ran.push(run.argv.join(" "));
            const answer = () => messageListener({ type: "done", stdout: "ok\n", exitCode: 0 });
            if (hold.on) hold.release.push(answer);
            else answer();
          },
          onMessage: (listener) => {
            messageListener = listener;
          },
          onExit: (listener) => {
            exitListeners.push(listener);
          },
          kill: () => {
            if (child.killed) return;
            child.killed = true;
            // The app's own spawner reports an exit on a later turn, after the kill returns.
            queueMicrotask(() => {
              for (const listener of exitListeners) listener(null);
            });
          },
          die: () => child.kill(),
        };
        children.push(child);
        return child;
      },
    },
  };
}

const channels: AxiChannel[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const channel of channels.splice(0)) channel.close();
});

async function door() {
  const stand = spawner();
  const channel = await AxiChannel.open({
    spawner: stand.spawner,
    binDir: "/unused",
    version: "9.9.9-test",
    keysDir: join(scratchDir("infinitary-spare-"), "task-channel"),
  });
  channels.push(channel);
  const ask = async (...argv: string[]): Promise<string> => {
    const request = Object.assign(
      Readable.from([
        Buffer.from(
          `tool=infinitary-axi&${argv.map((a) => `arg=${encodeURIComponent(a)}`).join("&")}`,
        ),
      ]),
      { headers: {} },
    );
    let body = "";
    const response = {
      writeHead: () => {},
      end: (text: string) => {
        body = text;
      },
    };
    await channel.person(request as never, response as never, {} as never);
    return body;
  };
  return { ...stand, channel, ask };
}

describe("the captain door's spare command process", () => {
  it("starts none for a command that is not a window command, and one when a window command first runs", async () => {
    const { children, ask } = await door();
    await ask("card", "list");
    await ask("task", "list");
    expect(children.map((child) => child.ran)).toEqual([["card list"], ["task list"]]);

    await ask("window", "commands");
    // This command's own process, and one more started ahead.
    expect(children).toHaveLength(4);
    expect(children[3]?.ran).toEqual([]);
  });

  it("uses the spare once and starts the next one once that command has answered", async () => {
    const { children, ask } = await door();
    await ask("window", "commands");
    const spare = children[1];
    await ask("window", "run", "settings.open");
    expect(spare?.ran).toEqual(["window run settings.open"]);
    expect(children).toHaveLength(3);
    await ask("window", "run", "settings.open");
    expect(children[2]?.ran).toEqual(["window run settings.open"]);
    expect(children).toHaveLength(4);
    expect(children.filter((child) => child.ran.length > 1)).toEqual([]);
  });

  it("stops the spare after ten idle minutes and starts none until a window command asks again", async () => {
    vi.useFakeTimers();
    const { children, ask } = await door();
    await ask("window", "commands");
    const spare = children[1];
    vi.advanceTimersByTime(SPARE_IDLE_MS - 1);
    expect(spare?.killed).toBe(false);
    vi.advanceTimersByTime(1);
    expect(spare?.killed).toBe(true);

    await ask("card", "list");
    expect(children).toHaveLength(3);
    expect(children[2]?.ran).toEqual(["card list"]);
    await ask("window", "commands");
    expect(children).toHaveLength(5);
  });

  it("never hands a command a spare that has died, and stops the spare at quit", async () => {
    const { children, channel, ask } = await door();
    await ask("window", "commands");
    children[1]?.die();
    const out = await ask("window", "run", "settings.open");
    expect(out).toContain("ok");
    // A cold start for the command and a fresh spare behind it.
    expect(children).toHaveLength(4);
    expect(children[1]?.ran).toEqual([]);
    expect(children[2]?.ran).toEqual(["window run settings.open"]);
    channel.close();
    expect(children[3]?.killed).toBe(true);
  });

  it("keeps the next spare when a used spare's own process exits, and stops it at quit", async () => {
    const { children, channel, ask } = await door();
    await ask("window", "commands");
    await ask("window", "run", "settings.open");
    expect(children[1]?.killed).toBe(true);
    expect(children[2]?.killed).toBe(false);
    const out = await ask("window", "run", "settings.open");
    expect(out).toContain("ok");
    expect(children[2]?.ran).toEqual(["window run settings.open"]);
    channel.close();
    expect(children[3]?.killed).toBe(true);
  });

  it("never arms a spare for a crewmate's command, nor gives it one", async () => {
    const { children, channel, ask } = await door();
    const crew = (
      channel as unknown as {
        run: (
          grant: unknown,
          command: { tool: string; argv: string[]; bin: string; cwd: string },
        ) => Promise<unknown>;
      }
    ).run.bind(channel);
    const grant = { taskId: "crew", keyFile: "", digest: "", tools: {}, parked: new Map() };
    // A crewmate's window-named command arms nothing.
    await crew(grant, { tool: "infinitary-files-axi", argv: ["window"], bin: "x", cwd: "" });
    expect(children).toHaveLength(1);
    // With a spare waiting for the captain, the crewmate still starts its own process.
    await ask("window", "commands");
    expect(children).toHaveLength(3);
    await crew(grant, { tool: "infinitary-files-axi", argv: ["ls"], bin: "x", cwd: "" });
    expect(children).toHaveLength(4);
    expect(children[2]?.ran).toEqual([]);
    expect(children[3]?.ran).toEqual(["ls"]);
  });

  it("starts the spare once the first window command has answered, never beside it", async () => {
    const { children, hold, ask } = await door();
    hold.on = true;
    const answered = ask("window", "commands");
    await vi.waitFor(() => expect(hold.release).toHaveLength(1));
    expect(children).toHaveLength(1);
    hold.release[0]?.();
    await answered;
    expect(children).toHaveLength(2);
    expect(children[1]?.ran).toEqual([]);
  });

  it("keeps one spare when two of the captain's commands answer together", async () => {
    const { children, hold, channel, ask } = await door();
    await ask("window", "commands");
    hold.on = true;
    const first = ask("window", "run", "settings.open");
    const second = ask("window", "run", "settings.open");
    await vi.waitFor(() => expect(hold.release).toHaveLength(2));
    for (const release of hold.release) release();
    await Promise.all([first, second]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(children.filter((child) => !child.killed)).toHaveLength(1);
    channel.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(children.filter((child) => !child.killed)).toEqual([]);
  });

  it("starts no spare when the app quits while the captain's command runs", async () => {
    const { children, hold, channel, ask } = await door();
    await ask("window", "commands");
    hold.on = true;
    const running = ask("window", "run", "settings.open");
    await vi.waitFor(() => expect(hold.release).toHaveLength(1));
    channel.close();
    await running;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(children.filter((child) => !child.killed)).toEqual([]);
  });

  it("starts no spare when a crewmate's command answers while the captain's command runs", async () => {
    const { children, hold, channel, ask } = await door();
    const crew = (
      channel as unknown as {
        run: (
          grant: unknown,
          command: { tool: string; argv: string[]; bin: string; cwd: string },
        ) => Promise<unknown>;
      }
    ).run.bind(channel);
    const grant = { taskId: "crew", keyFile: "", digest: "", tools: {}, parked: new Map() };
    await ask("window", "commands");
    hold.on = true;
    const captain = ask("window", "run", "settings.open");
    await vi.waitFor(() => expect(hold.release).toHaveLength(1));
    const crewmate = crew(grant, { tool: "infinitary-files-axi", argv: ["ls"], bin: "x", cwd: "" });
    await vi.waitFor(() => expect(hold.release).toHaveLength(2));
    hold.release[1]?.();
    await crewmate;
    expect(children).toHaveLength(3);
    hold.release[0]?.();
    await captain;
    expect(children).toHaveLength(4);
    expect(children[3]?.ran).toEqual([]);
  });

  it("answers the captain's command when its spare cannot start, and the next command starts cold", async () => {
    const { children, spawner, ask } = await door();
    const spawn = spawner.spawn;
    let refuse = true;
    spawner.spawn = () => {
      if (children.length === 1 && refuse) {
        refuse = false;
        throw new Error("no process");
      }
      return spawn();
    };
    expect(await ask("window", "commands")).toContain("ok");
    expect(children).toHaveLength(1);
    expect(await ask("window", "run", "settings.open")).toContain("ok");
    expect(children[1]?.ran).toEqual(["window run settings.open"]);
  });

  it("keeps the next spare its own ten idle minutes when the spare before it was used", async () => {
    vi.useFakeTimers();
    const { children, ask } = await door();
    await ask("window", "commands");
    vi.advanceTimersByTime(SPARE_IDLE_MS - 60_000);
    await ask("window", "run", "settings.open");
    const next = children[2];
    vi.advanceTimersByTime(60_000);
    expect(next?.killed).toBe(false);
    vi.advanceTimersByTime(SPARE_IDLE_MS - 60_000);
    expect(next?.killed).toBe(true);
  });

  it("keeps the next spare its own ten idle minutes when the spare before it died", async () => {
    vi.useFakeTimers();
    const { children, ask } = await door();
    await ask("window", "commands");
    children[1]?.die();
    await Promise.resolve();
    vi.advanceTimersByTime(60_000);
    await ask("window", "run", "settings.open");
    const next = children[3];
    expect(next?.ran).toEqual([]);
    vi.advanceTimersByTime(SPARE_IDLE_MS - 60_000);
    expect(next?.killed).toBe(false);
  });
});
