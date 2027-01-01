import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { sdkBundledClaudeClient, writeMockClaudeClient } from "../../../tests/e2e/mockClaudeClient";
import {
  answerText,
  beginAnthropicStream,
  finishAnthropicStream,
  type StubApi,
  type StubRequest,
  startStubApi,
  writeAnthropicToolUse,
} from "../../../tests/helpers/anthropicDialect";
import { crewmateToolDelegate } from "../../../tests/helpers/crewmateToolDelegate";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { crewmateContractStamp, crewmateSessionSpec } from "../orchestrator/crewSession";
import { appPathsFor, crewmateSessionsDir } from "../paths";
import { LOCAL_MACHINE_ID, type SessionSpec } from "../session/session";
import { CLAUDE_SEAT_TOOL_PREFIX } from "../storage/sessionReader";
import { SessionRecordStore } from "../storage/sessionRecordStore";
import { resolveClaudeExecutable } from "./claudeCli";
import { CLAUDE_MODEL_PROVIDER } from "./claudeQueryCore";
import { resetStoreLeasesForTest } from "./claudeStoreLease";
import { keepConversationsWhen } from "./fork_keptSwitch";
import { createClaudeSessionFactory } from "./session";

// The case starts the boxed client three times in turn, the second for two
// requests, as `claudeCrewContract.integration.test.ts` bounds its own starts:
// about 2 s a start on the Linux checks, five times, rounded up.
vi.setConfig({ testTimeout: 40_000 });

/**
 * The task's goal on the client the product would run (the installed one,
 * else the SDK's own), boxed against a local stub API and opened through
 * Claude's factory from the crewmate preset: a conversation reopened by a
 * newer build, whose prompt changed and which serves the app's tools as
 * commands, resumes under its own session id; its next request carries the
 * history, the note once and the tool it recorded; a call of that tool runs;
 * and the turn after is told nothing again.
 */

const MODEL = "claude-haiku-4-5";
/** Every crewmate prompt opens with it; the client's own housekeeping does not. */
const CREWMATE = "You are a crewmate";
const OLD_BUILD = "0.8.23+20261229.1811@aaaaaaaaa";
const NEW_BUILD = "0.8.23+20261230.1506@bbbbbbbbb";
const NOTE = `The app was updated from build ${OLD_BUILD} to build ${NEW_BUILD} since your last turn, and your conversation was kept`;
const REPORT = `${CLAUDE_SEAT_TOOL_PREFIX}report`;
const ASK_REPORT = "Report the count of keel bolts.";

let api: StubApi;

/** What a request holds since the model last spoke: the prompt, and whatever its client added to it. */
function sinceLastAnswer(request: StubRequest): string {
  const messages = request.body.messages ?? [];
  const last = messages.findLastIndex((message) => message.role === "assistant");
  return JSON.stringify(messages.slice(last + 1));
}

beforeAll(async () => {
  api = await startStubApi((body) => JSON.stringify(body.system ?? "").includes(CREWMATE));
  // Asked to report, the model calls the report tool by the name its conversation
  // recorded, and says a word once the tool's answer comes back.
  api.answer((request, res) => {
    const words = sinceLastAnswer(request);
    if (!words.includes(ASK_REPORT) || words.includes("tool_result"))
      return answerText(request, res, "Noted.");
    beginAnthropicStream(res, 42, request.n);
    writeAnthropicToolUse(res, 0, {
      id: `toolu_report_${request.n}`,
      name: REPORT,
      args: { text: "Twelve keel bolts, all tight." },
    });
    finishAnthropicStream(res, "tool_use", 7);
  });
});

afterAll(async () => {
  await api.close();
});

const stores: SessionRecordStore[] = [];

beforeEach(() => {
  keepConversationsWhen(() => true);
});

afterEach(async () => {
  keepConversationsWhen(() => false);
  resetStoreLeasesForTest();
  await Promise.all(stores.splice(0).map((store) => store.flushed()));
});

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

it("keeps a recorded conversation across a newer build on the client the product runs, tells it once, and answers the tool it recorded", async () => {
  const home = scratchDir("infinitary-claude-kept-home-");
  const client = resolveClaudeExecutable() ?? sdkBundledClaudeClient();
  const stub = writeMockClaudeClient(home, {
    turns: { baseUrl: api.url, credential: "subscription", maxRetries: 0, client },
  });
  const cwd = join(home, "worktrees", "repo");
  mkdirSync(cwd, { recursive: true });
  execFileSync("git", ["init", "-q", cwd]);
  const paths = appPathsFor(scratchDir("infinitary-claude-kept-app-"));
  const tempDir = scratchDir("infinitary-claude-kept-temp-");
  const store = new SessionRecordStore(crewmateSessionsDir(paths, "task-1"));
  stores.push(store);
  const env = { PATH: process.env.PATH ?? "", HOME: home, INFINITARY_CLAUDE_CLI: stub };
  const factory = createClaudeSessionFactory({
    configDir: join(home, ".claude"),
    env: () => env,
    clock: { now: () => Date.now(), register: () => () => {} },
    log: () => {},
    records: () => store,
  });
  const delegate = crewmateToolDelegate();
  const { calls, ...every } = delegate;
  /**
   * A build's crewmate: its preset's prompt and tools, stamped with the build that wrote them. Since
   * upstream v0.8.24 the preset serves the app's tools as commands alone, so a build from before
   * then, `commands` off, holds them typed beside its own.
   */
  const built = (build: string, commands: boolean, rule?: string): SessionSpec => {
    const preset = crewmateSessionSpec(
      paths,
      {
        ...every,
        machineId: LOCAL_MACHINE_ID,
        taskId: "task-1",
        cwd,
        tempDir,
        model: { provider: CLAUDE_MODEL_PROVIDER, id: MODEL },
      },
      { backend: "claude", accountId: "acct_claude" },
    );
    const spec: SessionSpec = commands
      ? preset
      : { ...preset, tools: [...preset.tools, ...(preset.appCommands ?? [])], appCommands: [] };
    if (spec.shape.turns !== "rolling") throw new Error("A crewmate's session is rolling.");
    const instructions = rule ? `${spec.instructions.base}\n\n${rule}` : spec.instructions.base;
    return {
      ...spec,
      instructions: { base: instructions },
      shape: {
        ...spec.shape,
        record: {
          ...spec.shape.record,
          stamp: crewmateContractStamp(instructions, spec.tools, build),
        },
      },
    };
  };
  /** One turn on the conversation `resume` names, then the client exits as at a quit. */
  const turn = async (opened: SessionSpec, text: string, resume?: string) => {
    if (opened.shape.turns !== "rolling") throw new Error("A crewmate's session is rolling.");
    const session = await factory.open({
      ...opened,
      shape: {
        ...opened.shape,
        record: {
          ...opened.shape.record,
          ...(resume ? { resume: { backend: "claude" as const, sessionId: resume } } : {}),
        },
      },
    });
    const renewal = session.takeRenewal();
    const at = api.requests.length;
    await session.prompt(text);
    session.dispose();
    await session.closed();
    await store.flushed();
    const requests = api.requests.slice(at);
    return {
      id: session.sessionId,
      renewal,
      requests: requests.map((request) => ({
        messages: JSON.stringify(request.body.messages ?? []),
        tools: (request.body.tools ?? []).map((tool) => tool.name),
      })),
    };
  };

  const older = built(OLD_BUILD, false);
  expect(older.tools.map((tool) => tool.name)).toContain("report");
  const started = await turn(older, "Remember the word cobalt.");
  expect(started.requests[0]?.tools).toContain(REPORT);

  // The newer build: a rule its prompt added, and the app's tools served as commands.
  const newer = built(NEW_BUILD, true, "A rule this build added for every crewmate.");
  expect(newer.tools.map((tool) => tool.name)).not.toContain("report");
  const kept = await turn(newer, ASK_REPORT, started.id);
  expect(kept.id).toBe(started.id);
  expect(kept.renewal).toBeUndefined();
  const [asked, answered] = kept.requests;
  if (!asked || !answered) throw new Error("the kept turn made no tool call");
  // The conversation went on: its history, the note once, and the tool it recorded.
  expect(asked.messages).toContain("cobalt");
  expect(occurrences(asked.messages, NOTE)).toBe(1);
  expect(asked.tools).toContain(REPORT);
  // The saved guidance is the newer build's whole prompt.
  const guidance = join(tempDir, "crewmate-guidance.md");
  expect(asked.messages).toContain(guidance);
  expect(readFileSync(guidance, "utf8")).toBe(newer.instructions.base);
  // The call ran the report and named the command that took the tool's place.
  expect(calls.filter((call) => call.callback === "onReport")).toHaveLength(1);
  expect(answered.messages).toContain(
    "In this build this tool is the command `infinitary-task-axi report` in your shell",
  );

  // The turn after is told nothing again: the note stands once in the conversation.
  const later = await turn(newer, "And again.", started.id);
  expect(later.id).toBe(started.id);
  expect(later.renewal).toBeUndefined();
  expect(occurrences(later.requests[0]?.messages ?? "", NOTE)).toBe(1);
  if (process.env.INFINITARY_CLAUDE_CREW_EVIDENCE === "1") {
    console.info(
      "kept-conversation-evidence",
      JSON.stringify({
        client,
        sameId: kept.id === started.id && later.id === started.id,
        noteInKeptTurn: occurrences(asked.messages, NOTE),
        noteInLaterTurn: occurrences(later.requests[0]?.messages ?? "", NOTE),
        toolsOffered: asked.tools,
        reportCalls: calls.filter((call) => call.callback === "onReport").length,
      }),
    );
  }
});
