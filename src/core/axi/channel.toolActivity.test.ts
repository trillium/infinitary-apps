import { execFile } from "node:child_process";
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
import { AxiChannel, type TaskShell } from "./channel";

/**
 * A crewmate's command on the tool call feed (FORK-1031, the captain's words:
 * "show the command that was ran and the data that was returned"): the shell
 * launcher in `resources/axi-bin` run by `sh`, reaching the task channel with
 * its task's key, as `channel.test.ts` runs it.
 */

const BIN_DIR = resolve(__dirname, "../../../resources/axi-bin");

let entry: string;
const channels: AxiChannel[] = [];
let stopFeed: (() => void) | undefined;

beforeAll(async () => {
  entry = await bundleAxiProcess();
}, 60_000);

afterEach(() => {
  for (const channel of channels.splice(0)) channel.close();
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
