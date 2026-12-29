import type { SentToolCall } from "@shared/toolActivity";
import { workRequests } from "@shared/work";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commandReaches, relayReaches } from "../axi/commandDoor";
import { PlacedRequests } from "../placed/placedRequests";
import type { BoundTool } from "../session/tools";
import { openInMemoryDatabase } from "../storage/db";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import {
  sendDoorCall,
  sendDoorCallsHome,
  sendTaskCallsHome,
  TOOL_ACTIVITY_ELSEWHERE,
} from "./sendHome";
import {
  keepSentToolActivity,
  PERSON_CALLER,
  recentToolActivity,
  setToolActivity,
  watchCommand,
  watchTools,
} from "./toolActivity";

/**
 * The feed shows other computers' calls (the task's goal: the Infinitary tool
 * calls and infinitary-axi commands of crewmates placed on other computers,
 * and commands typed at a computer whose window controls the first mate,
 * under the same switch; the original ask: "show the command that was ran and
 * the data that was returned").
 */

const TOKEN = "ghp_k3pT0kenInTheWords0123456789abcdEF";

function tool(name: string, run: BoundTool["run"]): BoundTool {
  return { name, label: name, description: name, parameters: {} as BoundTool["parameters"], run };
}

/** A stand-in home link: each request it was told, answered when the test says. */
function heard() {
  const told: { channel: string; args: unknown }[] = [];
  const answers: { resolve: () => void; reject: (error: Error) => void }[] = [];
  const tell = (channel: string, args: unknown) => {
    told.push({ channel, args });
    return new Promise<unknown>((resolve, reject) => {
      answers.push({ resolve: () => resolve({ ok: true }), reject });
    });
  };
  return { told, answers, tell };
}

/** Lets each queued request's answer settle. */
const settled = () => new Promise((done) => setTimeout(done, 0));

const stops: (() => void)[] = [];
beforeEach(() => setToolActivity(false));
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  setToolActivity(false);
});

describe("a computer that runs work", () => {
  it("sends a placed task's tool call and command to its home, redacted before they leave", async () => {
    const home = heard();
    stops.push(sendTaskCallsHome(home.tell, () => [TOOL_ACTIVITY_ELSEWHERE]));
    const [report] = watchTools([tool("report", async () => ({ text: "Reported." }))], {
      task: "t-placed",
    });
    expect(await report.run({ text: `Rotated the deploy key ${TOKEN}.` })).toEqual({
      text: "Reported.",
    });
    await watchCommand(
      { task: "t-placed" },
      { bin: "/Users/builder/Library/Infinitary/axi-bin/infinitary-stops-axi", argv: [] },
      async () => ({ exitCode: 0, stdout: "No stops are registered for this task.\n" }),
    );

    // One request at a time: the command waits for the tool call's answer.
    await settled();
    expect(home.told).toHaveLength(1);
    home.answers[0]?.resolve();
    await settled();
    expect(home.told).toHaveLength(2);
    const sent = home.told.map(({ channel, args }) => {
      expect(channel).toBe("inf:work:tool-activity");
      // The home parses what came with the work request's own schema.
      return workRequests["inf:work:tool-activity"].request.parse(args)[0];
    });
    expect(sent.map((request) => request.task)).toEqual(["t-placed", "t-placed"]);
    expect(sent[0]?.call).toMatchObject({
      kind: "tool",
      tool: "report",
      ran: "report(text)",
      outcome: "ok",
      args: '{"text":"Rotated the deploy key [redacted token]."}',
      returned: "Reported.",
    });
    expect(sent[1]?.call).toMatchObject({
      kind: "command",
      tool: "infinitary-stops-axi",
      ran: "infinitary-stops-axi",
      outcome: "ok",
      returned: "No stops are registered for this task.\n",
    });
    expect(JSON.stringify(home.told)).not.toContain(TOKEN);
  });

  it("sends nothing to a home that does not list the change, and the call answers as before", async () => {
    const home = heard();
    stops.push(sendTaskCallsHome(home.tell, () => ["tool-activity"]));
    const [report] = watchTools([tool("report", async () => ({ text: "Reported." }))], {
      task: "t-placed",
    });
    expect(await report.run({ text: "Listed this task's stops." })).toEqual({ text: "Reported." });
    await settled();
    expect(home.told).toEqual([]);
  });

  it("drops a request the home did not answer and sends the next call", async () => {
    const home = heard();
    stops.push(sendTaskCallsHome(home.tell, () => [TOOL_ACTIVITY_ELSEWHERE]));
    const [progress] = watchTools(
      [tool("note_progress", async () => ({ text: "Noted on your task's timeline." }))],
      { task: "t-placed" },
    );
    await progress.run({ text: "Read the brief" });
    await settled();
    home.answers[0]?.reject(new Error("The home is out of reach."));
    await settled();
    await progress.run({ text: "Wrote the tests" });
    expect(home.told).toHaveLength(2);
    const second = workRequests["inf:work:tool-activity"].request.parse(home.told[1]?.args)[0];
    // Said once: the first call is not sent again.
    expect(second.call.args).toBe('{"text":"Wrote the tests"}');
  });
});

describe("a computer whose window controls the first mate", () => {
  it("sends the person's command from its door, and leaves a task's call to the task's sender", async () => {
    const sent: SentToolCall[] = [];
    stops.push(
      sendDoorCallsHome(async (call) => {
        sent.push(call);
      }),
    );
    await watchCommand(
      PERSON_CALLER,
      { bin: "/usr/local/bin/infinitary-axi", argv: ["task", "search", `deploy key ${TOKEN}`] },
      async () => ({ exitCode: 0, stdout: "No tasks match.\n" }),
    );
    const [report] = watchTools([tool("report", async () => ({ text: "Reported." }))], {
      task: "t-elsewhere",
    });
    await report.run({ text: "Listed this task's stops." });
    await settled();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      kind: "command",
      tool: "infinitary-axi",
      ran: "infinitary-axi task search 'deploy key [redacted token]'",
      returned: "No tasks match.\n",
    });
  });

  // FORK-1414's rule holds for a window's commands: a key's request shows by its name alone.
  it("sends a code host sign-in typed at its door by the request's name, without the key", async () => {
    const key = "madeup7customapikey4plainwords";
    const sent: SentToolCall[] = [];
    stops.push(
      sendDoorCallsHome(async (call) => {
        sent.push(call);
      }),
    );
    await watchCommand(
      PERSON_CALLER,
      {
        bin: "/usr/local/bin/infinitary-axi",
        argv: [
          "api",
          "inf:forges:sign-in-key",
          JSON.stringify({ kind: "gitlab", address: "https://code.example.invalid", key }),
        ],
      },
      async () => ({
        exitCode: 0,
        stdout: 'channel: "inf:forges:sign-in-key"\nvalue:\n  ok: false\n',
      }),
    );
    await settled();
    expect(sent).toMatchObject([
      {
        kind: "command",
        tool: "infinitary-axi",
        ran: "infinitary-axi api inf:forges:sign-in-key [arguments hidden]",
        returned: "[answer hidden]",
      },
    ]);
    expect(JSON.stringify(sent)).not.toContain(key);
  });

  it("sends over the window's link only while the first mate lists the change", async () => {
    const invoked: { channel: string; args: unknown }[] = [];
    const link = (changes: string[]) => ({
      state: () => ({ homeChanges: changes }) as never,
      invoke: async (channel: string, args: unknown) => {
        invoked.push({ channel, args });
        return { ok: true };
      },
    });
    const call: SentToolCall = {
      at: 1_797_938_759_472,
      kind: "command",
      tool: "infinitary-axi",
      ran: "infinitary-axi allowance",
      outcome: "ok",
      durationMs: 41,
      args: "",
      argsOmitted: 0,
      returned: "You have used 12% of this week's allowance.\n",
      returnedOmitted: 0,
      pictures: 0,
    };
    await sendDoorCall(link(["command-relay"]) as never, call);
    expect(invoked).toEqual([]);
    await sendDoorCall(link(["command-relay", TOOL_ACTIVITY_ELSEWHERE]) as never, call);
    expect(invoked).toEqual([{ channel: "inf:tool-activity:ran", args: [{ call }] }]);
  });

  // The window's own program alone sends it: a page or a command never writes a call into the feed.
  it("leaves the request to the window's program, never the command at either door", () => {
    expect(commandReaches("inf:tool-activity:ran")).toBe(false);
    expect(relayReaches("inf:tool-activity:ran")).toBe(false);
  });
});

describe("the home", () => {
  const typed = {
    at: 1_797_938_759_472,
    kind: "command" as const,
    tool: "infinitary-stops-axi",
    ran: "infinitary-stops-axi",
    outcome: "ok" as const,
    durationMs: 366,
    args: "",
    argsOmitted: 0,
    returned: `Stopped the server holding ${TOKEN}.`,
    returnedOmitted: 0,
    pictures: 0,
  };

  function requests() {
    const tasks = new TaskService({ db: openInMemoryDatabase(), strict: true });
    tasks.projects.ensureForRepo({ id: "website", name: "website" });
    seedTask(tasks, {
      id: "t-placed",
      title: "List the stops",
      repoId: "website",
      status: "running",
      deviceId: "dev-mini",
    });
    const answerer = new PlacedRequests(
      { tasks } as never,
      {
        nameOf: (id: string) => (id === "dev-mini" ? "Mac mini" : "Studio"),
      } as never,
    );
    return { tasks, answerer, key: tasks.get("t-placed")?.key };
  }

  it("keeps a placed task's calls under its key and its computer's name, redacted again here", async () => {
    setToolActivity(true);
    const { answerer, key } = requests();
    await expect(
      answerer.answer("dev-mini", "inf:work:tool-activity", { task: "t-placed", call: typed }),
    ).resolves.toEqual({ ok: true });
    expect(recentToolActivity()).toMatchObject([
      {
        seq: 1,
        tool: "infinitary-stops-axi",
        caller: key,
        computer: "Mac mini",
        returned: "Stopped the server holding [redacted token].",
      },
    ]);
  });

  it("keeps a call that ended as its task closed, and refuses one for a task another computer holds", async () => {
    setToolActivity(true);
    const { tasks, answerer } = requests();
    await expect(
      answerer.answer("dev-studio", "inf:work:tool-activity", { task: "t-placed", call: typed }),
    ).rejects.toThrow();
    tasks.close("t-placed", { status: "dropped", reason: "cancelled", actor: "captain" });
    await answerer.answer("dev-mini", "inf:work:tool-activity", { task: "t-placed", call: typed });
    expect(recentToolActivity().map((event) => event.computer)).toEqual(["Mac mini"]);
  });

  it("keeps nothing another computer sends while the switch is off", () => {
    keepSentToolActivity(typed, PERSON_CALLER, "Window Mac");
    setToolActivity(true);
    expect(recentToolActivity()).toEqual([]);
    keepSentToolActivity(typed, PERSON_CALLER, "Window Mac");
    expect(recentToolActivity()).toMatchObject([{ caller: PERSON_CALLER, computer: "Window Mac" }]);
  });
});
