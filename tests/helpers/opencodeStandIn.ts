/**
 * A scripted stand-in for `opencode acp`, for the OpenCode free-models
 * backend's tests (approved OpenCode plan: test against a stand-in, never a
 * sign-in). It speaks JSON-RPC on stdin and stdout, one message per line,
 * and plays one scenario: the version it names, the models it offers, and
 * what each prompt does.
 *
 *   node tests/helpers/opencodeStandIn.ts <scenario.json> <log.jsonl>
 */

import { appendFileSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

export type OpenCodeStandInStep =
  | { say: string }
  | { limit: { retryAfterMs: number } }
  | { other: { model: string; child?: boolean } }
  | { permission: true };

export type OpenCodeStandInScenario = {
  version?: string;
  current?: string;
  /** When false, set_config_option keeps the reopened model. */
  confirm?: boolean;
  offered?: { value: string; name: string }[];
  turns?: OpenCodeStandInStep[];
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
const turns = [...(scenario.turns ?? [])];
let current = scenario.current ?? "opencode/muse-ember-1.1-free";
let sessionId = "";
let nextId = 1;
let pendingPrompt: { id: number | string; sessionId: string; permission?: number } | undefined;

function log(row: Record<string, unknown>): void {
  appendFileSync(logPath, `${JSON.stringify(row)}\n`);
}

function send(message: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
}

function configOptions(value: string): unknown[] {
  return [
    {
      id: "model",
      category: "model",
      type: "select",
      currentValue: value,
      options: offered,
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
  env: {
    HOME: process.env.HOME,
    XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
    OPENCODE_CONFIG_DIR: process.env.OPENCODE_CONFIG_DIR,
    OPENCODE_DB: process.env.OPENCODE_DB,
    OPENCODE_DISABLE_PROJECT_CONFIG: process.env.OPENCODE_DISABLE_PROJECT_CONFIG,
    OPENCODE_API_KEY: process.env.OPENCODE_API_KEY,
  },
});

function play(id: number | string, step: OpenCodeStandInStep | undefined): void {
  if (!step || "say" in step) {
    if (step && "say" in step) {
      send({
        method: "session/update",
        params: {
          sessionId,
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: step.say },
          },
        },
      });
    }
    result(id, { stopReason: "end_turn" });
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
  if ("other" in step) {
    const update = step.other.child
      ? {
          sessionUpdate: "child_session_update",
          childSession: { model: step.other.model },
        }
      : {
          sessionUpdate: "config_option_update",
          configId: "model",
          currentValue: step.other.model,
          configOptions: configOptions(step.other.model),
        };
    send({ method: "session/update", params: { sessionId, update } });
    pendingPrompt = { id, sessionId };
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
      agentCapabilities: { _meta: { "opencode/child-session-updates": true } },
    });
    return;
  }
  if (method === "session/new") {
    sessionId = "ses_stand_in";
    result(id, { sessionId, configOptions: configOptions(current) });
    return;
  }
  if (method === "session/set_config_option") {
    const requested =
      params && typeof params === "object" && "value" in params && typeof params.value === "string"
        ? params.value
        : current;
    if (scenario.confirm !== false) current = requested;
    result(id, { configOptions: configOptions(current) });
    return;
  }
  if (method === "session/prompt") {
    play(id, turns.shift());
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
