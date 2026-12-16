import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CutOff } from "@shared/authFailure";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import * as m from "@shared/i18n/messages.generated";
import { OPENCODE_FREE_PROVIDER_ID } from "@shared/opencode";
import { Type } from "typebox";
import { afterEach, expect, it } from "vitest";
import { codingSpec } from "../../../tests/helpers/codingSession";
import type { OpenCodeStandInScenario } from "../../../tests/helpers/opencodeStandIn";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { AcpToolServerAddress } from "../acp/acpToolServer";
import type { ModelSession, SessionEvent } from "../session/session";
import type { BoundTool } from "../session/tools";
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

type SetUpOptions = { model?: string; tools?: BoundTool[]; resume?: string };

function setUp(scenario: OpenCodeStandInScenario, options: SetUpOptions = {}) {
  const model = options.model ?? MODEL;
  const home = scratchDir("infinitary-opencode-");
  const cwd = join(home, "project");
  mkdirSync(cwd);
  const recordDir = join(home, "record");
  const scenarioPath = join(home, "scenario.json");
  const logPath = join(home, "opencode-log.jsonl");
  writeScenario(scenarioPath, scenario);
  const cutOffs: [string, CutOff][] = [];
  const seenEnv: NodeJS.ProcessEnv[] = [];
  const factory = createOpenCodeSessionFactory({
    clientVersion: "9.9.9-test",
    cancelMs: 20,
    now: () => Date.parse("2026-12-14T12:00:00Z"),
    onCutOff: (accountId, cutOff) => cutOffs.push([accountId, cutOff]),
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
          },
      );
  return { start, events, cutOffs, seenEnv, recordDir, log, spec };
}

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
  expect(env?.HOME).not.toBe(env?.OPENCODE_CONFIG_DIR);
  expect(env?.XDG_CONFIG_HOME).toBeDefined();
  expect("XDG_CONFIG_HOME" in (env ?? {})).toBe(true);
  const config = JSON.parse(
    readFileSync(join(recordDir, "opencode", "opencode.json"), "utf8"),
  ) as {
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
  // The skill and code tools hide `report`; the rest take any model by name.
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

it("refuses a model that is not on the no-training list before it starts the program (approved OpenCode plan)", async () => {
  const { start } = setUp({}, { model: "big-pickle" });
  await expect(start()).rejects.toThrow(m.accountsOpenCodeNotAllowed({ model: "big-pickle" }));
});

it("sends no work when OpenCode does not confirm the model (approved OpenCode plan)", async () => {
  const { start } = setUp({ confirm: false, current: "opencode/big-pickle" });
  await expect(start()).rejects.toThrow(m.accountsOpenCodeUnconfirmed());
});

it("ends the turn when a child session names another model (approved OpenCode plan)", async () => {
  const { start, events } = setUp({
    turns: [{ other: { model: "opencode/big-pickle", child: true } }],
  });
  const session = await start();
  await session.prompt("continue");
  const failed = events.find((event) => event.type === "turn_failed");
  expect(failed).toMatchObject({
    type: "turn_failed",
    error: m.accountsOpenCodeOtherModel({ model: "opencode/big-pickle" }),
  });
});

it("holds the spent model until the free-limit retry, not the whole account (approved OpenCode plan)", async () => {
  const { start, events, cutOffs } = setUp({
    turns: [{ limit: { retryAfterMs: 4_400_000 } }],
  });
  const session = await start();
  await session.prompt("again");
  const resetAt = Date.parse("2026-12-14T12:00:00Z") + 4_400_000;
  expect(cutOffs).toEqual([
    ["acct_oc", { class: "no_headroom", model: MODEL, resetsAt: resetAt }],
  ]);
  expect(events.find((event) => event.type === "turn_failed")).toMatchObject({
    cutOff: { class: "no_headroom", model: MODEL, resetsAt: resetAt },
  });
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
    .map((row) => (row.in?.params as { prompt: { text: string }[] }).prompt.map((b) => b.text));
}

it("heads the first prompt with the crew's instructions, and again only after they change (approved OpenCode plan)", async () => {
  const { start, log } = setUp({ turns: [{ say: "a" }, { say: "b" }, { say: "c" }] });
  const session = await start();
  await session.prompt("first");
  await session.prompt("second");
  session.serveInstructions({ text: "Never open a browser.", sha: "s2", revision: 2 });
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
    run: async () => ({ content: [{ type: "text", text: "ok" }], details: {} }),
  };
  const { start, log } = setUp({}, { tools: [tool] });
  await start();
  const opened = log().find((row) => row.in?.method === "session/new");
  const server = (opened?.in?.params as { mcpServers: AcpToolServerAddress[] }).mcpServers[0];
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
