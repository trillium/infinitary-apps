import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CutOff } from "@shared/authFailure";
import * as m from "@shared/i18n/messages.generated";
import { OPENCODE_FREE_PROVIDER_ID } from "@shared/opencode";
import { afterEach, expect, it } from "vitest";
import { codingSpec } from "../../../tests/helpers/codingSession";
import type { OpenCodeStandInScenario } from "../../../tests/helpers/opencodeStandIn";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { ModelSession, SessionEvent } from "../session/session";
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

function setUp(scenario: OpenCodeStandInScenario, model = MODEL) {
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
      .map((line) => JSON.parse(line) as { in?: { method?: string; params?: unknown }; env?: Record<string, string>; permission?: unknown });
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
  };
  expect(config.share).toBe("disabled");
  expect(config.model).toBe(WIRE);
  expect(config.policies).toEqual([
    { action: "provider.use", resource: "*", effect: "deny" },
    { action: "provider.use", resource: "opencode", effect: "allow" },
    { action: "websearch.use", resource: "*", effect: "allow" },
  ]);
  expect(statSync(join(recordDir, "opencode")).mode & 0o777).toBe(0o700);
  await session.prompt("Reply with the word ready");
  expect(events.some((event) => event.type === "turn_closed")).toBe(true);
  expect(events.find((event) => event.type === "assistant_delta")).toMatchObject({ text: "ready" });
});

it("refuses a model that is not on the no-training list before it starts the program (approved OpenCode plan)", async () => {
  const { start } = setUp({}, "big-pickle");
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
