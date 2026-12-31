import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { HookCallback, Options } from "@anthropic-ai/claude-agent-sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Type } from "typebox";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { answering, baseSpec, result } from "../../../tests/helpers/claudeCrewmateScript";
import { codingSpec } from "../../../tests/helpers/codingSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  scriptedClaudeFactory,
  scriptedClaudeQuery as scriptedQuery,
  scriptedRecordsFlushed,
} from "../../../tests/helpers/scriptedClaudeQuery";
import { CREWMATE_CONTRACT_VERSION, crewmateContractStamp } from "../orchestrator/crewSession";
import type { ContractStamp } from "../session/session";
import type { BoundTool } from "../session/tools";
import type { KeptRecord } from "../storage/fork_keptRecord";
import { CLAUDE_SEAT_TOOL_SERVER } from "../storage/sessionReader";
import { SessionRecordStore, type SessionSidecarRecord } from "../storage/sessionRecordStore";
import { resetStoreLeasesForTest } from "./claudeStoreLease";
import { encodeClaudeProjectDir } from "./claudeTranscript";
import {
  CREWMATE_STAMP_VERSION,
  keptAcrossUpdate,
  keptChange,
  recordedTools,
} from "./fork_keptConversation";
import { keepConversationsWhen } from "./fork_keptSwitch";
import { keptNoteText } from "./fork_keptWords";

/**
 * The task's goal: a crewmate's Claude conversation reopened by a newer build
 * resumes under its own session id instead of starting over, behind the fork
 * setting "Update without stopping the crew" (on by default; off keeps the
 * renewal). Each test names the part of that goal it holds.
 */

const OLD_BUILD = "0.8.23+20261229.1811@aaaaaaaaa";
const NEW_BUILD = "0.8.23+20261230.1506@bbbbbbbbb";

beforeEach(() => {
  resetStoreLeasesForTest();
  keepConversationsWhen(() => true);
});

afterEach(async () => {
  keepConversationsWhen(() => false);
  await scriptedRecordsFlushed();
});

const tool = (name: string, description: string, text = "ok"): BoundTool => ({
  name,
  label: name,
  description,
  parameters: Type.Object({ note: Type.String() }),
  run: async (params) => ({ text: `${text}: ${(params as { note: string }).note}` }),
});

/**
 * One conversation reopened on whatever a build would serve it; the client
 * records each one it took a prompt in, as the real client does. The scripted
 * client asks no hook by itself: `asClient` asks as the real one would.
 */
function conversations() {
  const configDir = scratchDir("infinitary-claude-kept-");
  const recordDir = scratchDir("infinitary-claude-kept-copy-");
  const scratch = scratchDir("infinitary-claude-kept-temp-");
  const { factory, harness } = scriptedQuery({
    onInput: answering(() => [result({ cost: 0.01, input: 10, output: 2 })]),
  });
  const store = new SessionRecordStore(recordDir);
  const sessions = scriptedClaudeFactory({ configDir, query: factory, records: () => store });
  return {
    store,
    scratch,
    async open(
      instructions: string,
      tools: BoundTool[],
      options: {
        resume?: string;
        build?: string;
        stamp?: ContractStamp;
        commands?: BoundTool[];
        /** What the client does with the options it was handed, such as asking a hook. */
        asClient?: (handed: Options) => Promise<void>;
      } = {},
    ) {
      const session = await sessions.open({
        ...codingSpec({
          binding: { backend: "claude", accountId: "acct_claude" },
          cwd: baseSpec.cwd,
          recordDir,
          instructions,
          tools,
          stamp: options.stamp ?? crewmateContractStamp(instructions, tools, options.build),
          ...(options.resume
            ? { resume: { backend: "claude", sessionId: options.resume } as const }
            : {}),
        }),
        scratch,
        ...(options.commands ? { appCommands: options.commands } : {}),
      });
      const renewal = session.takeRenewal();
      await session.prompt("carry on");
      const handed = harness().options;
      await options.asClient?.(handed);
      const client = join(
        configDir,
        "projects",
        encodeClaudeProjectDir(baseSpec.cwd),
        `${session.sessionId}.jsonl`,
      );
      mkdirSync(dirname(client), { recursive: true });
      appendFileSync(client, `${JSON.stringify({ type: "user", uuid: "u1" })}\n`);
      session.dispose();
      await session.closed();
      await store.flushed();
      return { id: session.sessionId, renewal, resumed: handed.resume, handed };
    },
  };
}

/** The note hook an attach added, or none. */
function noteHook(handed: Options): HookCallback | undefined {
  return handed.hooks?.UserPromptSubmit?.at(-1)?.hooks[0];
}

async function noteOf(handed: Options): Promise<string | undefined> {
  const hook = noteHook(handed);
  if (!hook) return undefined;
  const said = await hook(
    { hook_event_name: "UserPromptSubmit" } as Parameters<HookCallback>[0],
    undefined,
    { signal: new AbortController().signal },
  );
  const output = "hookSpecificOutput" in said ? said.hookSpecificOutput : undefined;
  return output?.hookEventName === "UserPromptSubmit" ? output.additionalContext : undefined;
}

const keptLines = (records: readonly SessionSidecarRecord[]) =>
  records.filter((record): record is KeptRecord => record.kind === "kept");

async function calling<T>(
  handed: Options,
  use: (client: Client) => Promise<T>,
): Promise<T | undefined> {
  const server = handed.mcpServers?.[CLAUDE_SEAT_TOOL_SERVER];
  if (!server || !("instance" in server)) return undefined;
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.instance.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    return await use(client);
  } finally {
    await client.close();
    await server.instance.close();
  }
}

const textOf = (answer: Awaited<ReturnType<Client["callTool"]>>) =>
  (answer.content as { type: string; text: string }[])[0]?.text;

describe("a crewmate's conversation kept across an update", () => {
  it("resumes the recorded session when only the build's prompt, tool list or a tool's words changed (goal part 1)", async () => {
    const c = conversations();
    const tools = [tool("report", "Report v1."), tool("emit_card", "Show a card v1.")];
    const started = await c.open("Crewmate prompt v1.", tools, { build: OLD_BUILD });
    expect(started.renewal).toBeUndefined();
    const updated = await c.open(
      "Crewmate prompt v2.",
      [tool("report", "Report v2."), tool("open_change", "Open a pull request.")],
      { resume: started.id, build: NEW_BUILD },
    );
    expect(updated).toMatchObject({ id: started.id, renewal: undefined, resumed: started.id });
  });

  it("starts over as before with the switch off (goal: off keeps the renewal)", async () => {
    keepConversationsWhen(() => false);
    const c = conversations();
    const tools = [tool("report", "Report v1.")];
    const started = await c.open("Crewmate prompt v1.", tools, { build: OLD_BUILD });
    const updated = await c.open("Crewmate prompt v2.", tools, {
      resume: started.id,
      build: NEW_BUILD,
    });
    expect(updated.id).not.toBe(started.id);
    expect(updated.renewal).toEqual({
      from: started.id,
      changed: ["prompt"],
      parts: { update: true, words: true },
    });
    // Neither conversation's record holds a line of what its crewmate knows.
    expect(keptLines(c.store.sidecar(started.id))).toEqual([]);
    expect(keptLines(c.store.sidecar(updated.id))).toEqual([]);
  });

  it("opens the next turn with one note naming the builds, the saved guidance and the tools whose words changed (goal part 2)", async () => {
    const c = conversations();
    const tools = [tool("report", "Report v1."), tool("emit_card", "Show a card v1.")];
    const started = await c.open("Crewmate prompt v1.", tools, { build: OLD_BUILD });
    expect(noteHook(started.handed)).toBeUndefined();
    const guidance = join(c.scratch, "crewmate-guidance.md");
    let note: string | undefined;
    let again: string | undefined;
    const updated = await c.open(
      "Crewmate prompt v2.",
      [tool("report", "Report v2."), tool("open_change", "Open a pull request.")],
      {
        resume: started.id,
        build: NEW_BUILD,
        asClient: async (handed) => {
          note = await noteOf(handed);
          again = await noteOf(handed);
        },
      },
    );
    expect(note).toBe(
      [
        `The app was updated from build ${OLD_BUILD} to build ${NEW_BUILD} since your last turn, and your conversation was kept: you go on here, with everything above still in it.`,
        "The instructions at the start of this conversation are the earlier build's, and the app cannot replace them in a kept conversation.",
        `This build's whole crewmate guidance is saved at ${guidance}. Read it before you go on, and where it differs from what you were told at the start, follow it.`,
        "Tools whose descriptions changed in this build, though you still see the earlier words: mcp__infinitary__report. A call the tool refuses says what it takes now.",
        "Tools this build no longer serves under these names: mcp__infinitary__emit_card. A call of one still answers, and says what to use in its place.",
        "Tools this build added, which a kept conversation is not given: mcp__infinitary__open_change. They come with your next conversation.",
        "The app's commands in your shell are this build's: read a command's --help before you rely on a flag you used before.",
      ].join("\n"),
    );
    // Once in a client's life, and once across them: the record says it was told.
    expect(again).toBeUndefined();
    expect(readFileSync(guidance, "utf8")).toBe("Crewmate prompt v2.");
    expect(updated.id).toBe(started.id);
    const reopened = await c.open(
      "Crewmate prompt v2.",
      [tool("report", "Report v2."), tool("open_change", "Open a pull request.")],
      { resume: started.id, build: NEW_BUILD },
    );
    expect(reopened).toMatchObject({ id: started.id, renewal: undefined });
    expect(noteHook(reopened.handed)).toBeUndefined();
  });

  it("still owes the note after a quit before the crewmate's next turn (goal part 2: the next turn opens with it)", async () => {
    const c = conversations();
    const tools = [tool("report", "Report v1.")];
    const started = await c.open("Crewmate prompt v1.", tools, { build: OLD_BUILD });
    // The client started and no prompt reached it: nothing asked for the note.
    const untold = await c.open("Crewmate prompt v2.", tools, {
      resume: started.id,
      build: NEW_BUILD,
    });
    expect(noteHook(untold.handed)).toBeDefined();
    const told = await c.open("Crewmate prompt v2.", tools, {
      resume: started.id,
      build: NEW_BUILD,
    });
    expect(await noteOf(told.handed)).toContain(
      `The app was updated from build ${OLD_BUILD} to build ${NEW_BUILD}`,
    );
  });

  it("names what moved since the crewmate was last told, at the update after a kept one (goal part 2)", async () => {
    const c = conversations();
    const started = await c.open("Crewmate prompt v1.", [tool("report", "Report v1.")], {
      build: OLD_BUILD,
    });
    await c.open("Crewmate prompt v2.", [tool("report", "Report v2.")], {
      resume: started.id,
      build: NEW_BUILD,
      asClient: async (handed) => void (await noteOf(handed)),
    });
    const later = "0.8.24+20270102.0900@ccccccccc";
    let note: string | undefined;
    const third = await c.open("Crewmate prompt v3.", [tool("report", "Report v2.")], {
      resume: started.id,
      build: later,
      asClient: async (handed) => {
        note = await noteOf(handed);
      },
    });
    expect(third.id).toBe(started.id);
    expect(note).toContain(`The app was updated from build ${NEW_BUILD} to build ${later}`);
    // The report tool's words stand as the crewmate was told of them at the last update.
    expect(note).not.toContain("Tools whose descriptions changed");
  });

  it("keeps answering a tool the conversation recorded that became a command, and names the command (goal part 3)", async () => {
    const c = conversations();
    const tools = [tool("report", "Report v1.", "reported")];
    const started = await c.open("Crewmate prompt v1.", tools, { build: OLD_BUILD });
    let listed: string[] | undefined;
    let answer: string | undefined;
    await c.open("Crewmate prompt v2.", [], {
      resume: started.id,
      build: NEW_BUILD,
      commands: tools,
      asClient: async (handed) => {
        await calling(handed, async (client) => {
          listed = (await client.listTools()).tools.map((each) => each.name);
          answer = textOf(
            await client.callTool({ name: "report", arguments: { note: "tests pass" } }),
          );
        });
      },
    });
    expect(listed).toEqual(["report"]);
    expect(answer).toBe(
      "In this build this tool is the command `infinitary-task-axi report` in your shell; your conversation was kept across the update, so the tool still answers, and its command's --help says what it takes.\n\nreported: tests pass",
    );
  });

  it("answers a renamed tool by running the one that took its place, and a removed one with what to use (goal part 3)", async () => {
    const served = [tool("show_card", "Show a card.", "shown")];
    const kept = recordedTools(["emit_card", "old_search", "dropped", "show_card"], {}, served, {
      emit_card: { to: "show_card" },
      old_search: { use: "Search with the shell's own tools." },
    });
    expect(kept.map((each) => each.name)).toEqual(["emit_card", "old_search", "dropped"]);
    const [renamed, removed, dropped] = kept as [BoundTool, BoundTool, BoundTool];
    expect((await renamed.run({ note: "plan" })).text).toBe(
      "This build names this tool mcp__infinitary__show_card; your conversation was kept across the update, so the name you called still answers.\n\nshown: plan",
    );
    expect(renamed.parameters).toBe(served[0]?.parameters);
    expect((await removed.run({})).text).toBe(
      "This build no longer has the tool mcp__infinitary__old_search, and nothing was done. Search with the shell's own tools.",
    );
    expect((await dropped.run({})).text).toBe(
      "This build no longer has the tool mcp__infinitary__dropped, and nothing was done. This build's guidance says what serves in its place.",
    );
  });

  it("starts over when a change marked as one a kept conversation cannot live with lies between (goal part 4)", async () => {
    const c = conversations();
    const tools = [tool("report", "Report v1.")];
    const started = await c.open("Crewmate prompt v1.", tools, { build: OLD_BUILD });
    const records = c.store.sidecar(started.id);
    const contract = records.find((record) => record.kind === "contract");
    if (contract?.kind !== "contract") throw new Error("the conversation has no contract stamp");
    // Its first attach recorded how many marked changes its build carried: none.
    expect(keptLines(records).map((record) => record.epoch)).toEqual([0]);
    const updated = crewmateContractStamp("Crewmate prompt v2.", tools, NEW_BUILD);
    expect(keptAcrossUpdate(records, contract, updated, undefined, 0)).toBe(true);
    expect(keptAcrossUpdate(records, contract, updated, undefined, 1)).toBe(false);
    // One that began after the marked change lives on through the next update.
    const after = records.map((record) =>
      record.kind === "kept" ? { ...record, epoch: 1 } : record,
    );
    expect(keptAcrossUpdate(after, contract, updated, undefined, 1)).toBe(true);
  });

  it("leaves every other renewal as it was (goal part 5)", async () => {
    const c = conversations();
    const tools = [tool("report", "Report v1.")];
    const started = await c.open("Crewmate prompt v1.", tools, { build: OLD_BUILD });
    // Words that moved under one build moved with a setting or a fact of the task.
    const setting = await c.open("Crewmate prompt v2.", tools, {
      resume: started.id,
      build: OLD_BUILD,
    });
    expect(setting.renewal).toEqual({
      from: started.id,
      changed: ["prompt"],
      parts: { update: false, words: true },
    });
    // Builds nothing names show no update.
    const unknown = await c.open("Crewmate prompt v3.", tools, { resume: setting.id });
    expect(unknown.renewal).toEqual({
      from: setting.id,
      changed: ["prompt"],
      parts: { words: true },
    });
    const records = c.store.sidecar(started.id);
    const contract = records.find((record) => record.kind === "contract");
    if (contract?.kind !== "contract") throw new Error("the conversation has no contract stamp");
    const updated = crewmateContractStamp("Crewmate prompt v2.", tools, NEW_BUILD);
    // Instructions served beside the prompt that changed, as the first mate's seat is served.
    expect(keptAcrossUpdate(records, contract, updated, "changed-instructions")).toBe(false);
    // A stamp that is not a crewmate's: the first mate's seat moves as before.
    expect(keptAcrossUpdate(records, contract, { ...updated, version: "4.75" }, undefined)).toBe(
      false,
    );
  });

  it("reads a crewmate's stamp by the version the crew's own stamp carries", () => {
    expect(CREWMATE_STAMP_VERSION).toBe(CREWMATE_CONTRACT_VERSION);
  });

  it("names nothing a build did not change", () => {
    const stamp = crewmateContractStamp(
      "Crewmate prompt v2.",
      [tool("report", "Report v1.")],
      NEW_BUILD,
    );
    const known = {
      build: OLD_BUILD,
      tool_shas: crewmateContractStamp("Crewmate prompt v1.", [tool("report", "Report v1.")]).tools,
    };
    expect(keptChange(known, stamp)).toEqual({
      from: OLD_BUILD,
      to: NEW_BUILD,
      reworded: [],
      added: [],
      gone: [],
    });
    expect(keptNoteText(keptChange(known, stamp), undefined)).toBe(
      [
        `The app was updated from build ${OLD_BUILD} to build ${NEW_BUILD} since your last turn, and your conversation was kept: you go on here, with everything above still in it.`,
        "The instructions at the start of this conversation are the earlier build's, and the app cannot replace them in a kept conversation.",
        "This build's guidance may differ from them in places; your next conversation starts on it.",
        "The app's commands in your shell are this build's: read a command's --help before you rely on a flag you used before.",
      ].join("\n"),
    );
  });
});
