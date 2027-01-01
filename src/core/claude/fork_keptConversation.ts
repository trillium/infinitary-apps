import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { HookCallback, Options } from "@anthropic-ai/claude-agent-sdk";
import { Type } from "typebox";
import { APP_TOOL_COMMANDS } from "../axi/appToolRegistry";
import type { SessionClock } from "../session/bounds";
import type { ContractStamp, SessionSpec } from "../session/session";
import type { BoundTool } from "../session/tools";
import type { KeptRecord } from "../storage/fork_keptRecord";
import { CLAUDE_SEAT_TOOL_SERVER } from "../storage/sessionReader";
import type { SessionRecordStore, SessionSidecarRecord } from "../storage/sessionRecordStore";
import { CLAUDE_TOOL_SERVER_RULE } from "./claudeSessionOptions";
import { claudeToolServer } from "./claudeTaskTools";
import { keepsConversations } from "./fork_keptSwitch";
import {
  commandToolWords,
  type KeptChange,
  keptNoteText,
  REMOVED_TOOL_DESCRIPTION,
  removedToolWords,
  renamedToolWords,
} from "./fork_keptWords";
import { servedTools } from "./fork_servedTools";

/**
 * A crewmate's Claude conversation kept across an app update
 * (docs/claude-client.md, "A conversation kept across an update";
 * .capabilities/kept-conversation.md).
 *
 * A resumed client serves the prompt, the tool list and each tool's words it
 * recorded at its start, so upstream starts a conversation over whenever the
 * build's differ. Kept instead, the conversation goes on under its own id on
 * what it recorded, and three things stand in for the new start: its next
 * prompt carries one note of what changed, the new build's whole guidance is
 * saved where the crewmate can read it, and every tool the client recorded
 * and still offers keeps answering.
 */

type ContractRecord = Extract<SessionSidecarRecord, { kind: "contract" }>;

/**
 * Changes a kept conversation cannot live with, oldest first: each row says
 * what the change did and why a conversation that began before it must start
 * over. A change that needs it adds its row here, in the same commit, and
 * every conversation whose crewmate was last told of an earlier build then
 * starts over at its next open, as it did before conversations were kept.
 * Rows are never removed or reordered: a conversation records how many it
 * has lived through.
 */
export const UNLIVABLE_CHANGES: readonly string[] = [];

/**
 * A crewmate tool a build renamed or removed, by the name conversations
 * recorded it under: `to` names the tool that took its place, which answers
 * the old name's calls, and `use` says in words what to do instead of a tool
 * that has no successor. A tool that became a command in the crewmate's shell
 * needs no row: the command registry names it. A change that renames or
 * removes a crewmate tool adds its row here, in the same commit.
 */
export const REPLACED_TOOLS: Readonly<Record<string, { to: string } | { use: string }>> = {};

/** The version every crewmate's contract stamp carries (`CREWMATE_CONTRACT_VERSION`). */
export const CREWMATE_STAMP_VERSION = "crewmate";

type Known = Pick<KeptRecord, "epoch" | "prompt_sha" | "tools_sha" | "tool_shas" | "build"> & {
  told: boolean;
};

/** The guidance the crewmate knows: what it was last told of, else what its client started on. */
function knownGuidance(records: readonly SessionSidecarRecord[], started: ContractRecord): Known {
  const told = records.findLast((record): record is KeptRecord => record.kind === "kept");
  // A conversation from before conversations were kept has lived through no marked change.
  return told ? { ...told, told: true } : { ...started, epoch: 0, told: false };
}

function sameTools(known: Known, stamp: ContractStamp): boolean {
  const current = stamp.tools;
  const recorded = known.tool_shas;
  if (!current || !recorded) return known.tools_sha === stamp.toolsSha;
  const names = Object.keys(current);
  return (
    names.length === Object.keys(recorded).length &&
    names.every((name) => recorded[name] === current[name])
  );
}

function sameGuidance(known: Known, stamp: ContractStamp): boolean {
  return known.prompt_sha === stamp.promptSha && sameTools(known, stamp);
}

/**
 * Whether a recorded crewmate conversation resumes under its own id although
 * the prompt array it would be served is not the one its client started
 * under (`ClaudeSessionRecord.changedSinceStart`, which asks before it
 * compares): the switch is on, the stamp is a crewmate's, so the first mate's
 * seat moves as before, and either the crewmate was already told of this very
 * guidance, or what moved since it was last told came with another build and
 * no change marked in `UNLIVABLE_CHANGES` lies between. Words or tools that
 * moved under one build moved with a setting or a fact of the task, and
 * builds nothing names show no update: both start over as before.
 */
export function keptAcrossUpdate(
  records: readonly SessionSidecarRecord[],
  started: ContractRecord,
  stamp: ContractStamp,
  instructionsSha: string | undefined,
  epoch = UNLIVABLE_CHANGES.length,
): boolean {
  if (!keepsConversations() || stamp.version !== CREWMATE_STAMP_VERSION) return false;
  if (started.instructions_sha !== instructionsSha) return false;
  const known = knownGuidance(records, started);
  if (sameGuidance(known, stamp)) return known.told;
  if (known.epoch < epoch) return false;
  return known.build !== undefined && stamp.build !== undefined && known.build !== stamp.build;
}

export function keptChange(
  known: Pick<KeptRecord, "tool_shas" | "build">,
  stamp: ContractStamp,
): KeptChange {
  const before = known.tool_shas ?? {};
  const now = stamp.tools ?? {};
  const names = (tools: Readonly<Record<string, string>>) => Object.keys(tools).sort();
  return {
    from: known.build,
    to: stamp.build,
    reworded: names(now).filter((name) => name in before && before[name] !== now[name]),
    added: names(now).filter((name) => !(name in before)),
    gone: names(before).filter((name) => !(name in now)),
  };
}

/** The command and verb a bound tool is in the crewmate's shell, when the registry lists it. */
function commandOf(tool: string): string | undefined {
  for (const def of APP_TOOL_COMMANDS)
    for (const verb of def.verbs) if (verb.tool === tool) return `${def.command} ${verb.verb}`;
  return undefined;
}

/**
 * The tools a kept conversation's client recorded and still offers that the
 * build no longer serves, each answering under its recorded name: a renamed
 * tool, or one that became a command, runs what took its place and says so
 * first; one with no successor says what to do instead.
 */
export function recordedTools(
  recorded: readonly string[],
  spec: Pick<SessionSpec, "appCommands">,
  served: readonly BoundTool[],
  replaced: Readonly<Record<string, { to: string } | { use: string }>> = REPLACED_TOOLS,
): BoundTool[] {
  const now = new Set(served.map((tool) => tool.name));
  return recorded
    .filter((name) => !now.has(name))
    .map((name): BoundTool => {
      const row = replaced[name];
      const successor =
        row && "to" in row ? served.find((tool) => tool.name === row.to) : undefined;
      const command = spec.appCommands?.find((tool) => tool.name === name);
      const runs = successor ?? command;
      if (!runs)
        return {
          name,
          label: name,
          description: REMOVED_TOOL_DESCRIPTION,
          parameters: Type.Object({}),
          run: async () => ({ text: removedToolWords(name, row) }),
        };
      const instead = successor
        ? renamedToolWords(successor.name)
        : commandToolWords(commandOf(name) ?? name);
      return {
        ...runs,
        name,
        run: async (params, signal) => {
          const output = await runs.run(params, signal);
          return { ...output, text: `${instead}\n\n${output.text}` };
        },
      };
    });
}

/** Where a kept conversation's crewmate reads the build's guidance, when it may read a file there. */
function guidancePath(
  store: SessionRecordStore,
  sessionId: string,
  spec: SessionSpec,
): string | undefined {
  if (spec.fenced) return undefined;
  return spec.scratch
    ? join(spec.scratch, "crewmate-guidance.md")
    : join(dirname(store.transcriptPath(sessionId)), `${sessionId}.guidance.md`);
}

function keptRecord(stamp: ContractStamp, at: number): KeptRecord {
  return {
    kind: "kept",
    at,
    epoch: UNLIVABLE_CHANGES.length,
    prompt_sha: stamp.promptSha,
    tools_sha: stamp.toolsSha,
    ...(stamp.tools ? { tool_shas: { ...stamp.tools } } : {}),
    ...(stamp.build ? { build: stamp.build } : {}),
  };
}

/** What `ClaudeRollingSession.attach` hands a kept conversation's attach, after the session's id. */
export type KeptAttach = [
  options: Options,
  spec: SessionSpec,
  stamp: ContractStamp | undefined,
  /** The client holds a transcript of the session, so it resumes on what it recorded. */
  recorded: boolean,
];

/**
 * A crewmate's client is about to start (`ClaudeRollingSession.attach`), its
 * options built: a conversation that was kept gets the tools its client
 * recorded beside the build's, and, when its crewmate has not been told of
 * this build's guidance, that guidance saved to a file and the note on its
 * next prompt, which the client adds as a hook's context. The note counts as
 * told once the client asks for it, so a quit before then tells it at the
 * next attach. A conversation the client has not recorded starts on what it
 * is served, and its record says so. With the switch off nothing is served
 * or recorded, as before conversations were kept. Nothing here fails an
 * attach: a line in the log says what was left out.
 */
export async function attachKept(
  store: SessionRecordStore,
  clock: SessionClock,
  note: (line: string) => void,
  sessionId: string,
  /** The contract the session's client started under (`ClaudeSessionRecord.startedUnder`). */
  started: ContractRecord | undefined,
  ...[options, spec, stamp, recorded]: KeptAttach
): Promise<void> {
  if (!keepsConversations()) return;
  if (spec.builtins !== "coding" || stamp?.version !== CREWMATE_STAMP_VERSION || !started) return;
  try {
    const records = store.sidecar(sessionId);
    const known = knownGuidance(records, started);
    const write = () => store.stamp(sessionId, keptRecord(stamp, clock.now()));
    if (!recorded) {
      if (!known.told || !sameGuidance(known, stamp)) await write();
      return;
    }
    serveRecordedTools(options, Object.keys(started.tool_shas ?? {}), spec);
    if (sameGuidance(known, stamp)) {
      if (!known.told) await write();
      return;
    }
    const guidance = guidancePath(store, sessionId, spec);
    if (guidance) {
      await mkdir(dirname(guidance), { recursive: true });
      await writeFile(guidance, spec.instructions.base, { mode: 0o600 });
    }
    const text = keptNoteText(keptChange(known, stamp), guidance);
    let told = false;
    const tell: HookCallback = async () => {
      if (told) return {};
      told = true;
      // i18n-exempt: a line in the app's log
      void write().catch((error: unknown) =>
        note(`the kept conversation's note was not recorded as told: ${String(error)}`),
      );
      return { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: text } };
    };
    options.hooks = {
      ...options.hooks,
      UserPromptSubmit: [...(options.hooks?.UserPromptSubmit ?? []), { hooks: [tell] }],
    };
  } catch (caught) {
    // i18n-exempt: a line in the app's log
    note(`the kept conversation was not served its note or recorded tools: ${String(caught)}`);
  }
}

/** The options' tool server rebuilt with the recorded tools the build no longer serves. */
function serveRecordedTools(
  options: Options,
  recorded: readonly string[],
  spec: SessionSpec,
): void {
  const server = options.mcpServers?.[CLAUDE_SEAT_TOOL_SERVER];
  const built = server && "instance" in server ? servedTools.get(server.instance) : undefined;
  const served = built?.tools ?? [];
  const added = recordedTools(recorded, spec, served);
  if (added.length === 0) return;
  options.mcpServers = {
    ...options.mcpServers,
    [CLAUDE_SEAT_TOOL_SERVER]: claudeToolServer([...served, ...added], built?.whole),
  };
  const allowed = options.allowedTools ?? [];
  if (!allowed.includes(CLAUDE_TOOL_SERVER_RULE))
    options.allowedTools = [...allowed, CLAUDE_TOOL_SERVER_RULE];
}
