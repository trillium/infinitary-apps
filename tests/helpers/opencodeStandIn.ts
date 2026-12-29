/**
 * A scripted stand-in for `opencode acp`, for the OpenCode free-models
 * backend's tests (approved OpenCode plan: test against a stand-in, never a
 * sign-in). It speaks JSON-RPC on stdin and stdout, one message per line,
 * and plays one scenario: the version it names, the models it offers, and
 * what each prompt does.
 *
 *   node tests/helpers/opencodeStandIn.ts <scenario.json> <log.jsonl>
 */

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";

export type OpenCodeStandInStep =
  | { say: string; afterMs?: number; thenOther?: string }
  | { limit: { retryAfterMs: number } }
  | { other: { model: string } }
  | { child: true }
  | {
      tool: {
        name: string;
        args: Record<string, unknown>;
        result: string;
        kind?: string;
        /** The answer's `rawOutput.metadata`, as 2.5.1 sends for a shell call. */
        metadata?: Record<string, unknown>;
        /** The turn ends with the call never completed. */
        open?: boolean;
      };
    }
  | { stop: string }
  | { hang: true }
  | { permission: true };

export type OpenCodeStandInScenario = {
  version?: string;
  current?: string;
  /** False keeps the opening model on a set; "silent" answers naming none. */
  confirm?: boolean | "silent";
  /** Offers the thinking levels 2.5.1 offers. */
  effort?: boolean;
  offered?: { value: string; name: string }[];
  /** A newer list, told after the first: by an update, or by the set answer. */
  later?: { offered: { value: string; name: string }[]; via: "update" | "set" };
  turns?: OpenCodeStandInStep[];
  /** A saved sign-in the program copies into a new database, as 2.5.1 does. */
  signedIn?: boolean;
};

const scenarioPath = process.argv[2];
const logPath = process.argv[3];
if (!scenarioPath || !logPath) {
  process.stderr.write("usage: opencodeStandIn.ts <scenario.json> <log.jsonl>\n");
  process.exit(2);
}

const scenario = JSON.parse(readFileSync(scenarioPath, "utf8")) as OpenCodeStandInScenario;
const offered = scenario.offered ?? [
  { value: "opencode/deepseek-v4.1-flash-free", name: "DeepSeek V4.1 Flash Free" },
  { value: "opencode/big-pickle", name: "Big Pickle" },
];
let current = scenario.current ?? "opencode/muse-ember-1.1-free";
let sessionId = "";
let nextId = 1;
let pendingPrompt: { id: number | string; sessionId: string; permission?: number } | undefined;

const logFile: string = logPath;

function log(row: Record<string, unknown>): void {
  appendFileSync(logFile, `${JSON.stringify(row)}\n`);
}

function send(message: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
}

const effort = {
  id: "effort",
  category: "thought_level",
  type: "select",
  currentValue: "default",
  options: ["low", "high", "max", "default"].map((value) => ({ value, name: value })),
};

function configOptions(value: string, models = offered): unknown[] {
  return [
    ...(scenario.effort ? [effort] : []),
    {
      id: "model",
      category: "model",
      type: "select",
      currentValue: value,
      options: models,
    },
  ];
}

function result(id: number | string, body: unknown): void {
  send({ id, result: body });
}

function fail(id: number | string, error: Record<string, unknown>): void {
  send({ id, error });
}

log({
  pid: process.pid,
  env: {
    HOME: process.env.HOME,
    XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
    OPENCODE_CONFIG_DIR: process.env.OPENCODE_CONFIG_DIR,
    OPENCODE_DB: process.env.OPENCODE_DB,
    OPENCODE_DISABLE_PROJECT_CONFIG: process.env.OPENCODE_DISABLE_PROJECT_CONFIG,
    OPENCODE_API_KEY: process.env.OPENCODE_API_KEY,
  },
});

/** The database the program makes on its first start, with the tables the app reads. */
function openDatabase(): DatabaseSync | undefined {
  const path = process.env.OPENCODE_DB;
  if (!path) return undefined;
  const fresh = !existsSync(path);
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE IF NOT EXISTS credential (id TEXT PRIMARY KEY)");
  db.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT)");
  if (fresh && scenario.signedIn) db.exec("INSERT INTO credential (id) VALUES ('saved')");
  return db;
}

const database = openDatabase();

function update(body: Record<string, unknown>): void {
  send({ method: "session/update", params: { sessionId, update: body } });
}

function words(text: string, meta?: Record<string, unknown>): void {
  update({
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text },
    ...(meta ? { _meta: meta } : {}),
  });
}

function moveTo(model: string): void {
  update({ sessionUpdate: "config_option_update", configOptions: configOptions(model) });
}

const usage = { inputTokens: 11, outputTokens: 3, totalTokens: 14 };

function play(id: number | string, step: OpenCodeStandInStep | undefined): void {
  if (!step) {
    result(id, { stopReason: "end_turn", usage });
    return;
  }
  if ("say" in step) {
    pendingPrompt = { id, sessionId };
    setTimeout(() => {
      if (pendingPrompt?.id !== id) return;
      pendingPrompt = undefined;
      words(step.say);
      result(id, { stopReason: "end_turn", usage });
      const other = step.thenOther;
      if (other) setTimeout(() => moveTo(other), 10);
    }, step.afterMs ?? 0);
    return;
  }
  if ("stop" in step) {
    result(id, { stopReason: step.stop, usage });
    return;
  }
  if ("limit" in step) {
    fail(id, {
      code: -32603,
      message:
        "Internal error: Free usage limit reached. Connect a provider or subscribe to OpenCode Go to keep going, or switch models.",
      data: {
        service: "session",
        errorName: "provider.free-limit",
        status: 429,
        retryAfterMs: step.limit.retryAfterMs,
      },
    });
    return;
  }
  if ("tool" in step) {
    const { name, args, result: text, kind, metadata, open } = step.tool;
    const toolCallId = `call-${nextId++}`;
    const call = { toolCallId, title: name, ...(kind ? { kind } : {}) };
    update({ sessionUpdate: "tool_call", ...call, status: "pending", rawInput: {} });
    update({ sessionUpdate: "tool_call_update", ...call, status: "in_progress", rawInput: args });
    if (!open) {
      update({
        sessionUpdate: "tool_call_update",
        toolCallId,
        status: "completed",
        content: [{ type: "content", content: { type: "text", text } }],
        ...(metadata ? { rawOutput: { metadata } } : {}),
      });
    }
    result(id, { stopReason: "end_turn", usage });
    return;
  }
  pendingPrompt = { id, sessionId };
  if ("hang" in step) return;
  if ("other" in step) {
    moveTo(step.other.model);
    return;
  }
  if ("child" in step) {
    // As 2.5.1 sends a child session's words: the parent's id, the child in `_meta`.
    words("from the child", {
      "opencode/child-session": { id: "ses_child", parentID: sessionId, depth: 1 },
    });
    return;
  }
  const permissionId = nextId++;
  send({
    id: permissionId,
    method: "session/request_permission",
    params: {
      sessionId,
      toolCall: { toolCallId: "call-1", title: "Write a file" },
      options: [
        { optionId: "always", name: "Always allow", kind: "allow_always" },
        { optionId: "once", name: "Allow once", kind: "allow_once" },
      ],
    },
  });
  pendingPrompt = { id, sessionId, permission: permissionId };
}

function handle(message: Record<string, unknown>): void {
  const method = typeof message.method === "string" ? message.method : "";
  const id = message.id;
  const params = message.params;
  log({ in: { method, id, params } });
  if (method === "session/cancel" && pendingPrompt) {
    result(pendingPrompt.id, { stopReason: "cancelled" });
    pendingPrompt = undefined;
    return;
  }
  if (id === undefined) return;
  if (typeof id !== "number" && typeof id !== "string") return;
  if (method === "initialize") {
    result(id, {
      protocolVersion: 1,
      agentInfo: { name: "OpenCode", version: scenario.version ?? "2.5.1" },
      agentCapabilities: {
        sessionCapabilities: { resume: {} },
        _meta: { "opencode/child-session-updates": true },
      },
    });
    return;
  }
  if (method === "session/new") {
    log({ credentials: database?.prepare("SELECT count(*) AS n FROM credential").get()?.n });
    sessionId = "ses_stand_in";
    result(id, { sessionId, configOptions: configOptions(current) });
    if (scenario.later?.via === "update") {
      update({
        sessionUpdate: "config_option_update",
        configOptions: configOptions(current, scenario.later.offered),
      });
    }
    return;
  }
  if (method === "session/resume") {
    sessionId = (params as { sessionId: string }).sessionId;
    result(id, { configOptions: configOptions(current) });
    return;
  }
  if (method === "session/set_config_option") {
    const asked = params as { configId?: string; value?: string };
    if (scenario.confirm === "silent") {
      result(id, {});
      return;
    }
    if (asked.configId !== "effort" && scenario.confirm !== false) current = asked.value ?? current;
    // After an update, the answer lists nothing, so the update alone carries the newer list.
    const later = scenario.later;
    const models = later && (later.via === "set" ? later.offered : []);
    result(id, { configOptions: configOptions(current, models) });
    return;
  }
  if (method === "session/prompt") {
    // Counted in the log, so a program started again plays the next turn.
    const heard = readFileSync(logFile, "utf8").split('"method":"session/prompt"').length - 1;
    play(id, scenario.turns?.[heard - 1]);
    return;
  }
  if (method === "session/close") {
    result(id, {});
    return;
  }
  if (!method && "result" in message) {
    if (pendingPrompt?.permission === id) {
      log({ permission: message.result });
      result(pendingPrompt.id, { stopReason: "end_turn" });
      pendingPrompt = undefined;
    }
    return;
  }
  fail(id, { code: -32601, message: `stand-in does not answer ${method}` });
}

const lines: string[] = [];
let wake: (() => void) | undefined;
createInterface({ input: process.stdin }).on("line", (line) => {
  lines.push(line);
  const resume = wake;
  wake = undefined;
  resume?.();
});

async function nextLine(): Promise<string> {
  while (lines.length === 0) await new Promise<void>((resolve) => (wake = resolve));
  return lines.shift() ?? "";
}

for (;;) {
  const line = await nextLine();
  if (!line.trim()) continue;
  handle(JSON.parse(line) as Record<string, unknown>);
}
