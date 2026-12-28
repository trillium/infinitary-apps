import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { bundleAxiProcess } from "../../../tests/helpers/axiProcessBundle";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { BrowserAnswer } from "../browser/crewmateCommands";
import type { CrewmateBrowser } from "../browser/taskBrowsers";
import { forkChildProcess } from "../sql/forkChildProcess";
import {
  recentToolActivity,
  setToolActivity,
  startToolActivity,
} from "../toolActivity/toolActivity";
import { AxiChannel, type CaptainTool, type TaskShell } from "./channel";

/**
 * A crewmate's command on the tool call feed (FORK-1031, the captain's words:
 * "show the command that was ran and the data that was returned"): the shell
 * launcher in `resources/axi-bin` run by `sh`, reaching the task channel with
 * its task's key, as `channel.test.ts` runs it.
 */

const BIN_DIR = resolve(__dirname, "../../../resources/axi-bin");

let entry: string;
const channels: AxiChannel[] = [];
const servers: Server[] = [];
let stopFeed: (() => void) | undefined;

beforeAll(async () => {
  entry = await bundleAxiProcess();
}, 60_000);

afterEach(() => {
  for (const channel of channels.splice(0)) channel.close();
  for (const server of servers.splice(0)) server.close();
  stopFeed?.();
  setToolActivity(false);
});

const READ: BrowserAnswer = {
  text: 'Page: "Sign up" at http://127.0.0.1:5555/\nrefs: g1\ndid: Read the page.',
  page: {
    title: "Sign up",
    url: "http://127.0.0.1:5555/",
    refs: "g1",
    controls: 2,
    errors: 0,
    did: "Read the page.",
  },
  body: 'outline: lines 1-2 of 2\nheading "Sign up" (level 1)\n  textbox "Name" [g1:e1]',
  next: [],
};

function browser(): CrewmateBrowser {
  const answer = async (): Promise<BrowserAnswer> => READ;
  return {
    navigate: answer,
    inspect: answer,
    act: answer,
    capture: answer,
    close: async () => ({ text: "Stopped this task's browser." }),
    pages: async () => ({ text: "One page is open.", pages: [] }),
  };
}

function shell(granted: TaskShell | undefined, args: string[]): Promise<number> {
  const env: NodeJS.ProcessEnv = {
    PATH: [...(granted?.path ?? [BIN_DIR]), process.env.PATH ?? ""].join(":"),
    HOME: process.env.HOME,
    ...(granted?.env ?? {}),
  };
  return new Promise((done) => {
    execFile("/bin/sh", ["-c", 'infinitary-browser-axi "$@"', "sh", ...args], { env }, (error) =>
      done(error ? Number((error as { code?: number }).code ?? 1) : 0),
    );
  });
}

describe("a crewmate's command on the tool call feed", () => {
  it("shows the line it ran under its task's key, with what it printed", async () => {
    stopFeed = startToolActivity({
      settings: { getToolActivity: () => true },
      tasks: { get: (id) => (id === "task-a" ? { key: "FORK-1031" } : undefined) },
    });
    const channel = await AxiChannel.open({
      spawner: forkChildProcess(entry),
      binDir: BIN_DIR,
      version: "9.9.9-test",
      keysDir: join(scratchDir("infinitary-axi-feed-"), "task-channel"),
    });
    channels.push(channel);
    const granted = channel.grant("task-a", { browser: browser() });

    expect(await shell(granted, ["snapshot"])).toBe(0);

    const shown = recentToolActivity().filter((event) => event.kind === "command");
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({
      tool: "infinitary-browser-axi",
      ran: "infinitary-browser-axi snapshot",
      caller: "FORK-1031",
      outcome: "ok",
    });
    expect(shown[0]?.returned).toContain('heading "Sign up"');
  });
});

/**
 * The person's own door (`AxiChannel.person`, which the command door calls
 * once it has read who asked) on a plain server, sent the form the launcher
 * in `resources/axi-bin/infinitary-axi` posts: its tool, each argument, the
 * path it ran from and its folder.
 */
async function personDoor(channel: AxiChannel, captain: Partial<CaptainTool>) {
  const server = createServer((request, response) => {
    void channel.person(request, response, { captain: captain as CaptainTool });
  });
  servers.push(server);
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const { port } = server.address() as AddressInfo;
  return async (argv: string[]): Promise<string> => {
    const form = new URLSearchParams({ tool: "infinitary-axi" });
    for (const arg of argv) form.append("arg", arg);
    form.append("bin", "/Applications/Infinitary.app/Contents/Resources/axi-bin/infinitary-axi");
    form.append("cwd", "/Users/sam/code/crawler");
    const answer = await fetch(`http://127.0.0.1:${port}/`, { method: "POST", body: form });
    return answer.text();
  };
}

describe("the person's own command on the tool call feed", () => {
  // The review of the connector's listen: a subscribed program's launcher runs
  // `mcp-listen` at the person's door every 45 seconds and after each update,
  // and none of those is a command the person ran (docs/tool-activity.md).
  it("leaves out the mcp launcher's listen and its end, and shows a command the person typed", async () => {
    stopFeed = startToolActivity({
      settings: { getToolActivity: () => true },
      tasks: { get: () => undefined },
    });
    const channel = await AxiChannel.open({
      spawner: forkChildProcess(entry),
      binDir: BIN_DIR,
      version: "9.9.9-test",
      keysDir: join(scratchDir("infinitary-axi-feed-"), "task-channel"),
    });
    channels.push(channel);
    const listened: unknown[] = [];
    const run = await personDoor(channel, {
      "captain.connector-listen": async (input) => {
        listened.push(input);
        return input.end
          ? { epoch: "1798107971776", lines: [] }
          : {
              epoch: "1798107971776",
              lines: [
                '{"jsonrpc":"2.0","method":"notifications/resources/updated","params":{"uri":"infinitary://cards"}}',
              ],
            };
      },
    });
    const session = "0123456789abcdef0123456789abcdef";

    expect(await run(["mcp-listen", "crawler-bot", "--session", session])).toBe(
      '0\n1798107971776\n{"jsonrpc":"2.0","method":"notifications/resources/updated","params":{"uri":"infinitary://cards"}}\n',
    );
    expect(await run(["mcp-listen", "crawler-bot", "--session", session, "--end"])).toMatch(/^0\n/);
    expect(listened).toMatchObject([
      { service: "crawler-bot", session },
      { service: "crawler-bot", session, end: true },
    ]);
    expect(recentToolActivity()).toEqual([]);

    expect(await run(["mcp"])).toMatch(/^2\n/);
    expect(recentToolActivity()).toMatchObject([
      { kind: "command", ran: "infinitary-axi mcp", caller: "you", outcome: "error" },
    ]);
  });
});
