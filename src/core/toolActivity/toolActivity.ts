import {
  ARGS_SHOWN,
  RETURNED_SHOWN,
  type SentToolCall,
  TOOL_NAME_SHOWN,
} from "@shared/toolActivity";
import { ToolContent } from "../connector/fork_toolContent";
import { PicturedAnswer } from "../connector/screenshotTool";
import { redactDeep, redactObserveText } from "../observe/redact";
import type { BoundTool, ToolOutput } from "../session/tools";
import type { SettingsStore } from "../storage/settingsStore";
import { ANSWER_HIDDEN, hiddenCommandWords, hiddenRequest } from "./credentialRequests";

/**
 * The tool-call feed (docs/tool-activity.md): one event for each Infinitary
 * tool call and each command the app runs on this computer, with what ran and
 * what came back, kept in memory for the live page a sidecar display shows.
 * It serves the same routes as beads-bridge's live feed; its events are its own.
 */

/** How many events the feed keeps; the oldest goes first. */
export const TOOL_ACTIVITY_KEPT = 200;
export { ARGS_SHOWN, RETURNED_SHOWN } from "@shared/toolActivity";

export type ToolActivityEvent = {
  /** Counts up from 1 since the feed last turned on, so a reader asks only for what is newer. */
  seq: number;
  /** When the call ended, in milliseconds since the epoch. */
  at: number;
  /** A tool a model or connected program called, or a command a shell or program ran. */
  kind: "tool" | "command";
  /** The tool's name, or the command's program as it was run. */
  tool: string;
  /**
   * What ran, as one line: the command line as typed, or the tool with its
   * argument names; secrets redacted, cut to `ARGS_SHOWN`.
   */
  ran: string;
  /** Who called it: a caller id (`firstmate`, `you`, `crew`), a task's key, or a connected program's name. */
  caller: string;
  outcome: "ok" | "error";
  durationMs: number;
  /**
   * The arguments as JSON, secrets redacted, cut to `ARGS_SHOWN`; empty for a
   * command typed in a shell, whose arguments are its `ran`.
   */
  args: string;
  /** How many characters of the arguments were cut, from `args` and from `ran`. */
  argsOmitted: number;
  /** What came back, or the error's words, secrets redacted, cut to `RETURNED_SHOWN`. */
  returned: string;
  returnedOmitted: number;
  /** How many pictures came back beside the words. */
  pictures: number;
  /** The computer the call ran on, for a call another computer sent; absent for this computer's own. */
  computer?: string;
};

/**
 * The caller ids of calls no task makes: the first mate's, the person's own at
 * the command door, and the crew's programs there. The page words each one.
 */
export const FIRST_MATE_CALLER = "firstmate";
export const PERSON_CALLER = "you";
export const CREW_CALLER = "crew";

/** Who called: a fixed name, or a task whose key is read when the call ends. */
export type ToolCaller = string | { task: string };

type Listener = (event: ToolActivityEvent) => void;

/**
 * Sends one call this computer ran to the home that keeps the feed, on a
 * computer whose app keeps no feed of its own: true when it took the call.
 */
export type ToolActivitySender = (caller: ToolCaller, call: SentToolCall) => boolean;

let enabled = false;
let seq = 0;
let kept: ToolActivityEvent[] = [];
const listeners = new Set<Listener>();
const senders = new Set<ToolActivitySender>();
const switches = new Set<(on: boolean) => void>();
let keyOf: (taskId: string) => string | undefined = () => undefined;

/** Whether calls are recorded now: the setting, on a computer whose app keeps the records. */
export function toolActivityOn(): boolean {
  return enabled;
}

/**
 * Turns recording on or off. Off empties the feed, so a call made before the
 * switch went off is not shown once it is on again.
 */
export function setToolActivity(on: boolean): void {
  if (on === enabled) return;
  enabled = on;
  // Off forgets every call and starts counting again, so a page still open
  // sees the count go back and drops what it showed.
  if (!on) {
    kept = [];
    seq = 0;
  }
  for (const heard of switches) {
    try {
      heard(on);
    } catch {
      // A listener's fault never stops the switch for the others.
    }
  }
}

/** Hears each turn of the switch; returns its stop. */
export function onToolActivitySwitch(heard: (on: boolean) => void): () => void {
  switches.add(heard);
  return () => switches.delete(heard);
}

/** Hears each new event; returns its stop. */
export function onToolActivity(heard: Listener): () => void {
  listeners.add(heard);
  return () => listeners.delete(heard);
}

/**
 * Hands each call this computer runs to `send` while it keeps no feed of its
 * own (docs/tool-activity.md, "Calls on other computers"); returns its stop.
 * A call no sender takes is not shown anywhere.
 */
export function sendToolActivity(send: ToolActivitySender): () => void {
  senders.add(send);
  return () => senders.delete(send);
}

/** The newest event's number, 0 while none is kept. */
export function newestToolActivity(): number {
  return seq;
}

/** The newest events, oldest first, at most `limit`, after `since` when given. */
export function recentToolActivity(limit = TOOL_ACTIVITY_KEPT, since = 0): ToolActivityEvent[] {
  const newer = since > 0 ? kept.filter((event) => event.seq > since) : kept;
  return newer.slice(Math.max(0, newer.length - Math.max(0, limit)));
}

/**
 * Starts the feed with the core: the saved setting turns it on or off, and a
 * task's key names its crewmate's calls. Returns the stop the core's dispose
 * calls, which turns it off, since a computer that stops keeping the records
 * runs none of the calls.
 */
export function startToolActivity(services: {
  settings: Pick<SettingsStore, "getToolActivity">;
  tasks: { get(id: string): { key: string } | undefined };
}): () => void {
  keyOf = (taskId) => services.tasks.get(taskId)?.key;
  setToolActivity(services.settings.getToolActivity());
  return () => {
    setToolActivity(false);
    keyOf = () => undefined;
  };
}

function cut(text: string, most: number): { text: string; omitted: number } {
  return text.length <= most
    ? { text, omitted: 0 }
    : { text: text.slice(0, most), omitted: text.length - most };
}

function asJson(value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return String(value);
  }
}

function callerName(caller: ToolCaller): string {
  if (typeof caller === "string") return caller;
  try {
    return keyOf(caller.task) ?? caller.task;
  } catch {
    return caller.task;
  }
}

function errorWords(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function keep(event: Omit<ToolActivityEvent, "seq">): void {
  seq += 1;
  const numbered: ToolActivityEvent = { seq, ...event };
  kept.push(numbered);
  if (kept.length > TOOL_ACTIVITY_KEPT) kept = kept.slice(kept.length - TOOL_ACTIVITY_KEPT);
  for (const heard of listeners) {
    try {
      heard(numbered);
    } catch {
      // One reader's fault never stops the others.
    }
  }
}

/**
 * Records one finished call: kept here while the setting is on, or handed to
 * a sender on a computer whose home keeps the feed. Never throws, and never
 * changes what the call answered: a fault here is the feed's alone.
 */
export function recordToolActivity(call: {
  kind: ToolActivityEvent["kind"];
  tool: string;
  ran: string;
  caller: ToolCaller;
  started: number;
  ok: boolean;
  args?: unknown;
  returned: string;
  pictures?: number;
}): void {
  if (!enabled && senders.size === 0) return;
  try {
    const at = Date.now();
    const args = cut(asJson(redactDeep(call.args)), ARGS_SHOWN);
    const returned = cut(redactObserveText(call.returned), RETURNED_SHOWN);
    // A command's line carries its arguments, inline JSON included, up to the channel's whole request.
    const ran = cut(redactObserveText(call.ran), ARGS_SHOWN);
    const shaped: SentToolCall = {
      at,
      kind: call.kind,
      tool: call.tool.slice(0, TOOL_NAME_SHOWN),
      ran: ran.text,
      outcome: call.ok ? "ok" : "error",
      durationMs: Math.max(0, at - call.started),
      args: args.text,
      argsOmitted: args.omitted + ran.omitted,
      returned: returned.text,
      returnedOmitted: returned.omitted,
      pictures: call.pictures ?? 0,
    };
    if (enabled) {
      keep({ ...shaped, caller: callerName(call.caller) });
      return;
    }
    for (const send of senders) if (send(call.caller, shaped)) return;
  } catch {
    // The feed shows calls; it never fails one.
  }
}

/**
 * Keeps a call another computer sent while the setting is on: a crewmate's
 * placed there, or the person's at a window that controls this first mate,
 * under its caller and that computer's name. What came is redacted again
 * here, so a sender's older patterns never decide alone what the page shows.
 */
export function keepSentToolActivity(
  call: SentToolCall,
  caller: string,
  computer: string | undefined,
): void {
  if (!enabled) return;
  keep({
    ...call,
    caller,
    ran: redactObserveText(call.ran),
    args: redactObserveText(call.args),
    returned: redactObserveText(call.returned),
    ...(computer ? { computer } : {}),
  });
}

/** A tool call written as one line: its name and the names of the arguments it was given. */
function toolLine(name: string, params: unknown): string {
  const names =
    params && typeof params === "object" && !Array.isArray(params) ? Object.keys(params) : [];
  return `${name}(${names.join(", ")})`;
}

/**
 * The same tools, each call recorded when it ends. The tool runs exactly as
 * before: its answer or its error passes through unchanged.
 */
export function watchTools<const T extends readonly BoundTool[]>(tools: T, caller: ToolCaller): T {
  // A seat names its tools as a tuple (firstmateSeat.ts); each watched tool keeps
  // its name, label and parameters in place, so the list keeps the tuple's type.
  return tools.map((tool) => ({
    ...tool,
    run: async (params: unknown, signal?: AbortSignal): Promise<ToolOutput> => {
      const started = Date.now();
      try {
        const output = await tool.run(params, signal);
        recordToolActivity({
          kind: "tool",
          tool: tool.name,
          ran: toolLine(tool.name, params),
          caller,
          started,
          ok: true,
          args: params,
          returned: output.text,
          pictures: output.images?.length ?? 0,
        });
        return output;
      } catch (error) {
        recordToolActivity({
          kind: "tool",
          tool: tool.name,
          ran: toolLine(tool.name, params),
          caller,
          started,
          ok: false,
          args: params,
          returned: errorWords(error),
        });
        throw error;
      }
    },
  })) as unknown as T;
}

/** One connected program's tool call (docs/connector.md, "The tools"), recorded when it ends. */
export async function watchConnectorCall<T>(
  program: string,
  name: string,
  args: unknown,
  call: () => Promise<T>,
): Promise<T> {
  const started = Date.now();
  try {
    const value = await call();
    const pictured = value instanceof PicturedAnswer;
    const media = value instanceof ToolContent;
    recordToolActivity({
      kind: "tool",
      tool: name,
      ran: toolLine(name, args),
      caller: program,
      started,
      ok: true,
      args,
      returned: asJson(pictured ? value.value : media ? value.withoutBytes() : value),
      pictures: pictured ? value.pictures.length : media ? value.pictures : 0,
    });
    return value;
  } catch (error) {
    recordToolActivity({
      kind: "tool",
      tool: name,
      ran: toolLine(name, args),
      caller: program,
      started,
      ok: false,
      args,
      returned: errorWords(error),
    });
    throw error;
  }
}

/** One argument as a shell would need it typed: quoted when it holds a space or a quote. */
function shellWord(word: string): string {
  return word === "" || /[\s'"\\$`]/.test(word) ? `'${word.replace(/'/g, `'\\''`)}'` : word;
}

/**
 * One command through the task channel or the command door, recorded when its
 * answer comes back: the line as it was typed, and what it printed with its
 * exit status, or the request's name alone where the line can carry a key
 * (credentialRequests.ts). `quiet` leaves out what is not a command a person ran, such as
 * the load wrapper's own claims.
 */
export async function watchCommand(
  caller: ToolCaller,
  command: { bin: string; argv: readonly string[]; quiet?: boolean },
  run: () => Promise<{ exitCode: number; stdout: string }>,
): Promise<{ exitCode: number; stdout: string }> {
  const started = Date.now();
  const outcome = await run();
  // The launcher sends the path it ran from; the name alone is what was typed.
  const name = command.bin.split(/[\\/]/).at(-1) || command.bin;
  if (!command.quiet) {
    const hidden = hiddenCommandWords(command.argv);
    const printed = hidden === undefined ? outcome.stdout : ANSWER_HIDDEN;
    recordToolActivity({
      kind: "command",
      tool: name,
      ran:
        hidden === undefined
          ? [name, ...command.argv].map(shellWord).join(" ")
          : `${name} ${hidden}`,
      caller,
      started,
      ok: outcome.exitCode === 0,
      returned:
        outcome.exitCode === 0
          ? printed
          : // i18n-exempt: a command's exit status, as a shell names it
            `exit ${outcome.exitCode}\n${printed}`,
    });
  }
  return outcome;
}

/**
 * One request a program sent the command door as JSON (docs/axi-commands.md,
 * "Infinitary over HTTP"), by its name alone where it can carry a key
 * (credentialRequests.ts).
 */
export function recordHttpCommand(call: {
  caller: ToolCaller;
  channel: string;
  args: readonly unknown[];
  started: number;
  ok: boolean;
  returned: unknown;
}): void {
  const hidden = hiddenRequest(call.channel, call.args);
  const returned = call.ok ? asJson(call.returned) : errorWords(call.returned);
  recordToolActivity({
    kind: "command",
    // i18n-exempt: an HTTP request line, not words
    tool: "POST /command",
    // i18n-exempt: an HTTP request line and the request's channel
    ran: `POST /command ${hidden ? hidden.name : call.channel}`.trimEnd(),
    caller: call.caller,
    started: call.started,
    ok: call.ok,
    args: hidden ? hidden.args : call.args,
    returned: hidden ? ANSWER_HIDDEN : returned,
  });
}
