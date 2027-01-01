import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import * as m from "@shared/i18n/messages.generated";
import { OPENCODE_FREE_PROVIDER_ID } from "@shared/opencode";
import { Type } from "typebox";
import { afterEach, expect, it, vi } from "vitest";
import { codingSpec } from "../../../tests/helpers/codingSession";
import type { OpenCodeStandInScenario } from "../../../tests/helpers/opencodeStandIn";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { AcpToolServerAddress } from "../acp/acpToolServer";
import { createCrewmateTranscriptResolver } from "../observe/transcriptSource";
import type { ModelSession, SessionEvent, TaskShell, ThinkingLevel } from "../session/session";
import type { BoundTool } from "../session/tools";
import type { TaskRecord } from "../storage/taskRecords";
import { createOpenCodeSessionFactory } from "./session";

/**
 * Intent: the approved OpenCode plan. A stand-in speaks the program's
 * protocol. No OpenCode sign-in and no network call.
 */

const STAND_IN = join(import.meta.dirname, "../../../tests/helpers/opencodeStandIn.ts");
const MODEL = "deepseek-v4.1-flash-free";
const WIRE = `opencode/${MODEL}`;

const open: ModelSession[] = [];
afterEach(async () => {
  for (const session of open.splice(0)) {
    session.dispose();
    await session.closed();
  }
});

type SetUpOptions = {
  model?: string;
  tools?: BoundTool[];
  resume?: string;
  thinking?: ThinkingLevel;
  shell?: TaskShell;
  cancelMs?: number;
  onOffered?: (accountId: string, models: readonly { id: string }[]) => void;
};

function setUp(scenario: OpenCodeStandInScenario, options: SetUpOptions = {}) {
  const model = options.model ?? MODEL;
  const home = scratchDir("infinitary-opencode-");
  const cwd = join(home, "project");
  mkdirSync(cwd);
  const recordDir = join(home, "record");
  const scenarioPath = join(home, "scenario.json");
  const logPath = join(home, "opencode-log.jsonl");
  writeScenario(scenarioPath, scenario);
  const seenEnv: NodeJS.ProcessEnv[] = [];
  const factory = createOpenCodeSessionFactory({
    clientVersion: "9.9.9-test",
    cancelMs: options.cancelMs ?? 20,
    ...(options.onOffered ? { onOffered: options.onOffered } : {}),
    now: () => Date.parse("2026-12-14T12:00:00Z"),
    env: () => ({
      HOME: join(home, "person"),
      XDG_CONFIG_HOME: join(home, "xdg"),
      OPENCODE_API_KEY: "not-for-this-run",
      PATH: process.env.PATH,
    }),
    program: (env) => {
      seenEnv.push(env);
      return { command: process.execPath, args: [STAND_IN, scenarioPath, logPath] };
    },
  });
  const spec = codingSpec({
    binding: { backend: "opencode", accountId: "acct_oc" },
    cwd,
    model: { provider: OPENCODE_FREE_PROVIDER_ID, id: model },
    recordDir,
    instructions: "You are a crewmate. Report with report.",
    ...(options.tools ? { tools: options.tools } : {}),
    ...(options.thinking ? { thinking: options.thinking } : {}),
    ...(options.shell ? { shell: options.shell } : {}),
    ...(options.resume ? { resume: { backend: "opencode", sessionId: options.resume } } : {}),
  });
  const events: SessionEvent[] = [];
  const start = async () => {
    const session = await factory.open(spec);
    open.push(session);
    session.subscribe((event) => events.push(event));
    return session;
  };
  const log = () =>
    readFileSync(logPath, "utf8")
      .split("\n")
      .filter(Boolean)
      .map(
        (line) =>
          JSON.parse(line) as {
            in?: { method?: string; params?: unknown };
            permission?: unknown;
            credentials?: number;
            pid?: number;
          },
      );
  /** The requests of one method the program heard, over every start of it. */
  const asked = (method: string) => log().filter((row) => row.in?.method === method);
  /** The pid of each program start, the sign-in clearing's included. */
  const pids = () => log().flatMap((row) => (row.pid ? [row.pid] : []));
  const failures = () => events.flatMap((event) => (event.type === "turn_failed" ? [event] : []));
  return { start, events, seenEnv, recordDir, log, spec, asked, pids, failures };
}

type ShellEvent = { tool: string; input: Record<string, unknown> };

function writeScenario(path: string, scenario: OpenCodeStandInScenario): void {
  writeFileSync(path, JSON.stringify(scenario));
}

it("sets and confirms the allowed model on every open, and keeps the run out of HOME and XDG (approved OpenCode plan)", async () => {
  const { start, events, seenEnv, recordDir, log } = setUp({
    current: "opencode/muse-ember-1.1-free",
    turns: [{ say: "ready" }],
  });
  const session = await start();
  expect(session.modelRef()).toEqual({ provider: OPENCODE_FREE_PROVIDER_ID, id: MODEL });
  const set = log().find((row) => row.in?.method === "session/set_config_option");
  expect(set?.in?.params).toMatchObject({ configId: "model", value: WIRE });
  const env = seenEnv[0];
  expect(env?.OPENCODE_CONFIG_DIR).toBe(join(recordDir, "opencode"));
  expect(env?.OPENCODE_DB).toBe(join(recordDir, "opencode", "opencode.db"));
  expect(env?.OPENCODE_DISABLE_PROJECT_CONFIG).toBe("1");
  expect(env?.OPENCODE_API_KEY).toBeUndefined();
  // The person's own folders reach the program as they were.
  expect(env?.HOME).toMatch(/person$/);
  expect(env?.XDG_CONFIG_HOME).toMatch(/xdg$/);
  const config = JSON.parse(readFileSync(join(recordDir, "opencode", "opencode.json"), "utf8")) as {
    share: string;
    policies: { action: string; effect: string; resource: string }[];
    model: string;
    permissions: unknown;
  };
  expect(config.share).toBe("disabled");
  expect(config.model).toBe(WIRE);
  expect(config.policies).toEqual([
    { action: "provider.use", resource: "*", effect: "deny" },
    { action: "provider.use", resource: "opencode", effect: "allow" },
    { action: "websearch.use", resource: "*", effect: "deny" },
  ]);
  // Its own `report` skill and code mode stand between a crewmate and the app's tools; the rest
  // take any model by name (docs/opencode-client.md).
  expect(config.permissions).toEqual(
    [
      "skill",
      "execute",
      "subagent",
      "classify",
      "generate_image",
      "generate_video",
      "question",
    ].map((action) => ({ action, resource: "*", effect: "deny" })),
  );
  expect(statSync(join(recordDir, "opencode")).mode & 0o777).toBe(0o700);
  await session.prompt("Reply with the word ready");
  expect(events.some((event) => event.type === "turn_closed")).toBe(true);
  expect(events.find((event) => event.type === "assistant_delta")).toMatchObject({ text: "ready" });
});

it("refuses a model that is not on the list before it starts the program (approved OpenCode plan)", async () => {
  const { start } = setUp({}, { model: "nemotron-3.5-lightning-free" });
  await expect(start()).rejects.toThrow(
    m.accountsOpenCodeNotAllowed({ model: "nemotron-3.5-lightning-free" }),
  );
});

it("sends no work when OpenCode does not confirm the model (approved OpenCode plan)", async () => {
  const { start } = setUp({ confirm: false, current: "opencode/big-pickle" });
  await expect(start()).rejects.toThrow(m.accountsOpenCodeUnconfirmed());
});

it("ends the turn and stops the program on another model, and sets the model again next time (approved OpenCode plan)", async () => {
  const run = setUp({ turns: [{ other: { model: "opencode/big-pickle" } }, { say: "back" }] });
  const session = await run.start();
  await session.prompt("go");
  expect(run.failures()[0]?.error).toBe(
    m.accountsOpenCodeOtherModel({ model: "opencode/big-pickle" }),
  );
  const first = run.pids().at(-1) ?? 0;
  await vi.waitFor(() => expect(() => process.kill(first, 0)).toThrow());
  await session.prompt("again");
  expect(run.asked("session/set_config_option")).toHaveLength(2);
  expect(run.failures()).toHaveLength(1);
});

it("stops the program when it moves model between turns (approved OpenCode plan)", async () => {
  const run = setUp({ turns: [{ say: "ready", thenOther: "opencode/big-pickle" }] });
  const session = await run.start();
  await session.prompt("go");
  const first = run.pids().at(-1) ?? 0;
  await vi.waitFor(() => expect(() => process.kill(first, 0)).toThrow());
});

it("ends the turn on a child session, which names no model (approved OpenCode plan)", async () => {
  const run = setUp({ turns: [{ child: true }] });
  const session = await run.start();
  await session.prompt("go");
  expect(run.failures()[0]?.error).toBe(m.accountsOpenCodeHelperSession());
  expect(run.events.some((event) => event.type === "assistant_delta")).toBe(false);
});

it("holds the spent model until the free-limit retry, and does not call the message read (approved OpenCode plan)", async () => {
  const run = setUp({ turns: [{ limit: { retryAfterMs: 3_600_000 } }] });
  const session = await run.start();
  await session.prompt("go");
  expect(run.failures()[0]).toMatchObject({
    error: m.accountsOpenCodeFreeLimit({ model: MODEL }),
    cutOff: {
      class: "no_headroom",
      model: MODEL,
      freeLimit: true,
      resetsAt: Date.parse("2026-12-14T13:00:00Z"),
    },
  });
  expect(run.events.some((event) => event.type === "input_read")).toBe(false);
});

it("answers a permission question once, never always (approved OpenCode plan)", async () => {
  const { start, log } = setUp({ turns: [{ permission: true }] });
  const session = await start();
  await session.prompt("write");
  expect(log()).toContainEqual({
    permission: { outcome: { outcome: "selected", optionId: "once" } },
  });
});

/** The text blocks of each prompt the program was sent. */
function prompts(rows: ReturnType<ReturnType<typeof setUp>["log"]>): string[][] {
  return rows
    .filter((row) => row.in?.method === "session/prompt")
    .map(
      (row) =>
        (row.in?.params as { prompt: { text: string }[] } | undefined)?.prompt.map((b) => b.text) ??
        [],
    );
}

it("heads the first prompt with the crew's instructions, and again only after they change (approved OpenCode plan)", async () => {
  const { start, log } = setUp({ turns: [{ say: "a" }, { say: "b" }, { say: "c" }] });
  const session = await start();
  await session.prompt("first");
  await session.prompt("second");
  session.serveInstructions({ text: "Never open a browser.", sha: "s2" });
  await session.prompt("third");
  const [first, second, third] = prompts(log());
  expect(first?.[0]).toContain("You are a crewmate. Report with report.");
  expect(first?.[1]).toBe("first");
  expect(second).toEqual(["second"]);
  expect(third?.[0]).toContain("Never open a browser.");
});

it("reopens a recorded conversation and sends the instructions to it again (approved OpenCode plan)", async () => {
  const { start, log } = setUp({ turns: [{ say: "back" }] }, { resume: "ses_recorded" });
  const session = await start();
  await session.prompt("carry on");
  const methods = log().flatMap((row) => (row.in?.method ? [row.in.method] : []));
  expect(methods).toContain("session/resume");
  expect(methods).not.toContain("session/new");
  expect(session.resume()).toEqual({ backend: "opencode", sessionId: "ses_recorded" });
  expect(prompts(log())[0]?.[0]).toContain("You are a crewmate.");
});

it("takes a saved sign-in out of the task's database before opening a session (approved OpenCode plan: no sign-in)", async () => {
  const { start, log } = setUp({ signedIn: true });
  await start();
  expect(log().find((row) => row.credentials !== undefined)?.credentials).toBe(0);
});

it("lists each app tool with its fields (approved OpenCode plan)", async () => {
  const parameters = Type.Object({ text: Type.String({ description: "What happened." }) });
  const tool: BoundTool = {
    name: "report",
    label: "Report",
    description: "Report to the first mate.",
    parameters,
    run: async () => ({ text: "ok" }),
  };
  const { start, log } = setUp({}, { tools: [tool] });
  await start();
  const opened = log().find((row) => row.in?.method === "session/new");
  const server = (opened?.in?.params as { mcpServers: AcpToolServerAddress[] } | undefined)
    ?.mcpServers[0];
  if (!server) throw new Error("No tool server was named.");
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(server.url), {
      requestInit: { headers: Object.fromEntries(server.headers.map((h) => [h.name, h.value])) },
    }),
  );
  const listed = await client.listTools();
  await client.close();
  expect(listed.tools[0]?.inputSchema).toMatchObject({
    properties: { text: { type: "string", description: "What happened." } },
    required: ["text"],
  });
});

it("starts the program in the task's shell environment (approved OpenCode plan)", async () => {
  const shell = { env: { INFINITARY_TASK: "task-1" }, path: ["/task/bin"] };
  const run = setUp({}, { shell });
  await run.start();
  expect(run.seenEnv[0]?.INFINITARY_TASK).toBe("task-1");
  expect(run.seenEnv[0]?.PATH?.startsWith("/task/bin")).toBe(true);
});

it("stops a turn without waiting, and leaves the next turn running (session contract: abort)", async () => {
  const run = setUp({ turns: [{ hang: true }, { say: "two", afterMs: 600 }] }, { cancelMs: 300 });
  const session = await run.start();
  const first = session.prompt("one");
  await vi.waitFor(() => expect(run.asked("session/prompt")).toHaveLength(1));
  const before = Date.now();
  const stopping = session.abort("stopped for a reason");
  await stopping;
  expect(Date.now() - before).toBeLessThan(300);
  await first;
  await session.prompt("two");
  expect(run.failures().map((event) => event.error)).toEqual(["stopped for a reason"]);
  expect(run.events).toContainEqual(expect.objectContaining({ text: "two" }));
});

it("reattaches to its conversation on the prompt after a detach (session contract: detach)", async () => {
  const run = setUp({ turns: [{ say: "one" }, { say: "two" }] });
  const session = await run.start();
  await session.prompt("first");
  await session.detach();
  await session.prompt("second");
  expect(run.asked("session/resume")).toHaveLength(1);
  expect(run.failures()).toEqual([]);
  expect(run.events).toContainEqual(expect.objectContaining({ text: "two" }));
});

it("tells the turn's usage, and fails a turn the program cut short (approved OpenCode plan: driven as Antigravity is)", async () => {
  const run = setUp({ turns: [{ say: "one" }, { stop: "max_tokens" }] });
  const session = await run.start();
  await session.prompt("first");
  expect(run.events).toContainEqual(
    expect.objectContaining({ type: "turn_end", usage: { input: 11, output: 3 } }),
  );
  await session.prompt("second");
  expect(run.failures()[0]?.error).toBe(m.accountsOpenCodeTurnEnded({ reason: "max_tokens" }));
});

it("keeps a transcript that Activity reads (approved OpenCode plan: driven as Antigravity is)", async () => {
  const tool = { name: "infinitary_report", args: { text: "done" }, result: "sent" };
  const run = setUp({ turns: [{ tool }] });
  const session = await run.start();
  await session.prompt("please report");
  const resolve = createCrewmateTranscriptResolver({
    backendOf: () => "opencode",
    configDirOf: () => undefined,
    recordDirOf: () => run.recordDir,
  });
  const source = resolve({
    id: "task-1",
    accountId: "acct_oc",
    sessionFile: `opencode:${session.sessionId}`,
  } as TaskRecord);
  expect(source.path).toBe(session.recordPath());
  const written = readFileSync(source.path ?? "", "utf8");
  expect(written).toContain("please report");
  expect(written).toContain('"arguments":{"text":"done"}');
  expect(written).toContain("sent");
});

it("runs at the thinking level asked for, or the nearest the model offers (approved OpenCode plan: driven as Antigravity is)", async () => {
  const run = setUp({ effort: true }, { thinking: "high" });
  const session = await run.start();
  expect(session.reasoning()?.level).toBe("high");
  expect(run.asked("session/set_config_option")[1]?.in?.params).toMatchObject({
    configId: "effort",
    value: "high",
  });
});

it("refuses a set answer that names no model, whatever the opening named (approved OpenCode plan)", async () => {
  const { start } = setUp({ current: WIRE, confirm: "silent" });
  await expect(start()).rejects.toThrow(m.accountsOpenCodeUnconfirmed());
});

it.each(["update", "set"] as const)(
  "tells the list the program offers after its first, by its %s answer (approved OpenCode plan)",
  async (via) => {
    const first = { value: WIRE, name: "DeepSeek V4.1 Flash Free" };
    const ember = { value: "opencode/muse-ember-1.1-free", name: "Muse Ember 1.1 Free" };
    const heard: string[][] = [];
    const { start } = setUp(
      { offered: [first], later: { offered: [first, ember], via } },
      { onOffered: (_account, models) => heard.push(models.map((model) => model.id)) },
    );
    await start();
    expect(heard.at(-1)).toEqual([WIRE, "opencode/muse-ember-1.1-free"]);
  },
);

it("sends each shell command to the audit listener alone, once, with its exit code (docs/audit-stream.md)", async () => {
  const shell = (
    command: string,
    more: { metadata?: Record<string, unknown>; open?: boolean },
  ) => ({
    tool: {
      name: "shell",
      kind: "execute",
      args: { command, description: "Run it", cwd: "sub" },
      result: "done",
      ...more,
    },
  });
  const { start, events } = setUp({
    turns: [shell("false", { metadata: { exit: 1 } }), shell("sleep 60", { open: true })],
  });
  const session = await start();
  const heard: unknown[] = [];
  session.shellCommands?.((body) => heard.push(body));
  await session.prompt("one");
  expect(heard).toEqual([
    expect.objectContaining({
      name: "shell.command",
      command: "false",
      description: "Run it",
      folder: "sub",
      success: false,
      exitCode: 1,
    }),
  ]);
  await session.prompt("two");
  expect(heard).toHaveLength(1);
  session.dispose();
  expect(heard[1]).toMatchObject({ command: "sleep 60", success: false });
  expect(heard).toHaveLength(2);
  expect(JSON.stringify(events)).not.toContain("sleep 60");
});

// The metadata 2.5.1 sent in a recording against a local fake model.
it.each([
  { metadata: { status: "completed", signal: "SIGTERM" }, record: { success: false } },
  { metadata: { status: "running", shellID: "sh_1" }, record: { jobId: "sh_1" } },
])("records how a command with no exit code ended: $metadata (docs/audit-stream.md)", async (c) => {
  const { start } = setUp({
    turns: [
      {
        tool: {
          name: "shell",
          kind: "execute",
          args: { command: "run" },
          result: "done",
          metadata: c.metadata,
        },
      },
    ],
  });
  const session = await start();
  const heard: unknown[] = [];
  session.shellCommands?.((body) => heard.push(body));
  await session.prompt("one");
  expect(heard).toEqual([expect.objectContaining({ command: "run", ...c.record })]);
});

it("has the program keep every shell command in the foreground, so no work runs outside a turn (docs/opencode-client.md)", async () => {
  const { start, recordDir } = setUp({});
  await start();
  const plugin = (await import(
    pathToFileURL(join(recordDir, "opencode", "plugins", "foreground-shell.js")).href
  )) as {
    default: {
      setup: (ctx: {
        tool: { hook: (name: string, run: (event: ShellEvent) => void) => void };
      }) => Promise<void>;
    };
  };
  const hooks = new Map<string, (event: ShellEvent) => void>();
  await plugin.default.setup({ tool: { hook: (name, run) => void hooks.set(name, run) } });
  const before = (event: ShellEvent) => {
    hooks.get("execute.before")?.(event);
    return event.input;
  };
  expect(
    before({ tool: "shell", input: { command: "pnpm test", background: true, timeout: 1500 } }),
  ).toEqual({ command: "pnpm test", background: false, timeout: 2147483647 });
  expect(before({ tool: "read", input: { path: "a" } })).toEqual({ path: "a" });
});
