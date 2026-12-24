import type { IncomingMessage, ServerResponse } from "node:http";
import type { CommandRelayAnswer, CommandRelayOp } from "@shared/commandRelay";
import {
  CORE_INVOKE_CHANNELS,
  type CoreInvokeChannel,
  invokeContract,
  PERSON_HERE_CHANNELS,
  PROGRAM_ONLY_CHANNELS,
} from "@shared/ipc";
import { cutText } from "@shared/textCut";
import { zodRefusal } from "@shared/zodRefusal";
import { z } from "zod";
import { asTheCommand } from "../askedFromTheCommand";
import { isJsonCommand } from "../connection/commandAdmission";
import { EventJournal, type JournalEntry, type JournalLimits } from "../connection/journal";
import type { Connector } from "../connector/connector";
import type { CoreDispatch } from "../dispatcher";
import { VIEWER_CHANNELS } from "../dispatcher/viewerChannels";
import type { CoreEventBus } from "../events";
import type { Inbox } from "../integrations";
import { INFINITARY_COMMAND } from "../integrations/commandWords";
import { type CallerReading, loopbackCaller } from "../placed/loopbackCaller";
import type { ShellGroup, ShellGroups } from "../placed/shellGroups";
import { CREW_CALLER, PERSON_CALLER } from "../toolActivity/toolActivity";
import { type AxiChannel, CaptainInvalid, type CaptainTool, type TaskTools } from "./channel";
import type { CommandRelay } from "./commandRelay";
import { answerHttpCommand } from "./httpCommands";
import {
  AXI_CREW_HEADER,
  AXI_KEY_HEADER,
  type CaptainOpInput,
  type InboxOpInput,
} from "./protocol";

/**
 * The door `infinitary-axi` enters through (docs/axi-commands.md,
 * "Infinitary from your terminal"; INF-1894, from INF-1880's and INF-1893's
 * agreed plans): a request the connection's local door admitted by its key
 * runs as the captain, the actor the window on this computer has, in a
 * command process of its own (`AxiChannel.person`).
 *
 * The inbox's switch in Settings, Integrations, is the command's: off, it
 * refuses every verb and the notes stay. It reaches every core request a
 * view of this computer reaches - not a computer's work, not Secrets, and
 * not what only a window asks (`VIEWER_CHANNELS`), such as a task browser's
 * pictures - and reads and
 * changes as the captain (INF-1895): each request runs as the command's
 * (`asTheCommand`), so what it changes is recorded as the captain's from
 * the command. Every argument list is checked against the published
 * contract before it is sent.
 *
 * The crew's programs (docs/axi-commands.md, "The crew's programs") are
 * refused until the captain turns on Let the crew run it under the switch:
 * a request from a program this app started, directly or through programs
 * it started - a crewmate's agent, its shell, a script it ran - whatever
 * that shell carries, and one from a program a crewmate shell the app
 * started left running in its process group, with `&` or nohup, until that
 * shell's task closes. Both are read from the system's process table
 * (`loopbackCaller`); a request that carries a task's key or the launcher's
 * crew mark (`AXI_CREW_HEADER`) is the crew's too. A program that starts a
 * group of its own, as setsid and tmux do, is not caught; a request whose
 * caller cannot be read is refused. Turned on, the crew reaches only what
 * reads (`crewReaches`), `watch`, and the inbox's notes and receipts: it
 * never acts in the captain's name, so nothing it asks is recorded as the
 * captain's, and a connected service's grants stay out of its reach.
 *
 * It keeps the pushes the core sends while the switch is on, in the
 * connection's own `EventJournal` bounded in bytes, so `watch` prints what
 * changed after a cursor, waits for the next change, and answers a cursor
 * from another run, from before the switch was off or older than it keeps
 * with `reloaded`.
 */

/** The next step for a command whose switch is off. */
export const INBOX_OFF_HELP = "Turn it on in Settings → Integrations";

/** What a command answers while its switch in Settings, Integrations, is off. */
export const INBOX_OFF_WORDS = `${INFINITARY_COMMAND} is off in Settings → Integrations.`;

export const CREW_REFUSED = `${INFINITARY_COMMAND} is for you, and a program Infinitary started asked while Let the crew run it is off, so nothing was sent.`;

/** The refusal's next step: no request through the command turns the switch on, so it names Settings. */
export const CREW_REFUSED_HELP = "You can turn on Let the crew run it in Settings → Integrations"; // i18n-exempt: a terminal command's answer, never shown in the window

/** The same step while the command is off, since Settings shows the crew's switch only once it is on. */
export const CREW_REFUSED_HELP_OFF =
  "You can turn on the Infinitary command, then Let the crew run it, in Settings → Integrations"; // i18n-exempt: a terminal command's answer, never shown in the window

/** A crew program asked for a change: what it may ask, and that nothing was sent. */
export function crewChangeRefused(what: string): string {
  // i18n-exempt: a terminal command's answer, never shown in the window
  return `${what} acts in your name, and a program Infinitary started may only read, watch and leave notes with ${INFINITARY_COMMAND}, so nothing was sent.`;
}

const CALLER_UNREAD = `Infinitary could not tell which program asked, so nothing was sent.`;

/** A refusal `person` answers: its words, and a help line when there is a next step. */
export type Refusal = { refused: string; help?: string };

export const UNREAD: Refusal = { refused: CALLER_UNREAD, help: `Run ${INFINITARY_COMMAND} again` };

/** Who asked a door: the crew or the person, or a refusal when the system could not tell. */
export type Asker = { crew: boolean } | { refused: Refusal };

/**
 * Who asked, for the first mate's door and a window app's alike: the crew -
 * a request carrying a task's key or the launcher's crew mark, a program the
 * app started (`appPid`), one in a crewmate shell's group (`shells`), or one
 * under another process the crew runs in (`alsoPids`) - or the person;
 * refused when the system could not name the caller. A system the app cannot
 * read callers on leaves the launcher's mark, from a shell that carries a
 * task's key, as the only sign of the crew.
 */
export async function askerOf(
  request: IncomingMessage,
  options: {
    appPid?: number;
    alsoPids?: readonly number[];
    shells?: (group: number) => ShellGroup | undefined;
  },
): Promise<Asker> {
  if (
    request.headers[AXI_CREW_HEADER] !== undefined ||
    request.headers[AXI_KEY_HEADER] !== undefined
  )
    return { crew: true };
  const { remotePort, localPort } = request.socket;
  const reading = await loopbackCaller(
    { clientPort: Number(remotePort), serverPort: Number(localPort) },
    {
      appPid: options.appPid ?? process.pid,
      ...(options.alsoPids ? { alsoPids: options.alsoPids } : {}),
      ...(options.shells ? { shells: options.shells } : {}),
    },
  );
  if (reading.status === "checked") return { crew: reading.crew };
  const refused = callerRefusal(reading);
  return refused ? { refused } : { crew: false };
}

/**
 * The refusal on a Linux computer whose /proc hides other accounts' programs
 * (`loopbackCaller`): every request reads the same, so asking again never helps.
 */
export const HIDDEN_CALLERS: Refusal = {
  // i18n-exempt: the command answers in English, as its usage line does
  refused: `Infinitary could not tell which program asked, because this computer hides other accounts' programs (the hidepid option on /proc), so nothing was sent.`,
  // i18n-exempt: the command answers in English, as its usage line does
  help: `Ask this computer's administrator to mount /proc without hidepid, or with gid= naming a group your account is in`,
};

/** The refusal a caller reading answers, if any (`askerOf`). */
export function callerRefusal(reading: CallerReading): Refusal | undefined {
  if (reading.status === "checked") return reading.crew ? { refused: CREW_REFUSED } : undefined;
  if (reading.status === "unsupported") return undefined;
  return reading.hidden ? HIDDEN_CALLERS : UNREAD;
}

/** Whether `infinitary-axi` reaches a core request at all, read or change. */
export function commandReaches(channel: CoreInvokeChannel): boolean {
  return (
    invokeContract[channel].reach !== "work" &&
    !channel.includes("secret") &&
    // Only a window asks these: a task browser's pictures, and this computer's own window.
    !VIEWER_CHANNELS.has(channel) &&
    // Only the window's own program asks these, such as a link it holds.
    !PROGRAM_ONLY_CHANNELS.has(channel) &&
    // No request through the command turns Let the crew run it on: that is a click in Settings.
    channel !== "inf:integrations:command-crew:set" &&
    // Only the person at this computer answers its yes, never a program.
    !PERSON_HERE_CHANNELS.has(channel)
  );
}

/** The window requests a program may run through another computer's window: its own screens' (`window run --on`). */
const RELAYED_WINDOW_CHANNELS: ReadonlySet<string> = new Set([
  "inf:window:run",
  "inf:window:commands",
]);

/**
 * Whether a command run from a computer whose window controls this first
 * mate may ask `channel`: what that window may ask (`reach: "views"`), and
 * the screens' window requests, which only the first mate can send on to
 * another screen. Nothing the command's own door refuses.
 */
export function relayReaches(channel: CoreInvokeChannel): boolean {
  return (
    commandReaches(channel) &&
    (invokeContract[channel].reach === "views" || RELAYED_WINDOW_CHANNELS.has(channel))
  );
}

/**
 * What a program the crew started reaches once the captain lets the crew run
 * the command: the reads the command reaches, never a change, such as a
 * card press, a word to the first mate or the crew's own switch.
 */
export function crewReaches(channel: CoreInvokeChannel): boolean {
  return commandReaches(channel) && invokeContract[channel].effect === "read";
}

/** The pushes `watch` never prints: Secrets stay the window's alone. */
function watchSees(channel: string): boolean {
  return !channel.includes("secret") && channel !== "inf:browser:frame";
}

export const COMMAND_CHANNELS: readonly CoreInvokeChannel[] =
  CORE_INVOKE_CHANNELS.filter(commandReaches);

const CREW_CHANNELS: readonly CoreInvokeChannel[] = CORE_INVOKE_CHANNELS.filter(crewReaches);

/**
 * What the door keeps for `watch --after`: a short history, bounded in bytes
 * as the connection's own journal is, since a push can be a whole board.
 */
const WATCH_KEPT: JournalLimits = { entries: 256, bytes: 4 * 1024 * 1024 };
/** How long `watch` may wait: inside the minute a command process is given. */
const WATCH_WAIT_CEILING_MS = 50_000;
/** How many changes one `watch` answer prints; its cursor reads on. */
const WATCH_PAGE = 100;
/** How much of a push one change line shows, unless `--channel` asks for it whole. */
const SUMMARY_CHARS = 160;

type Kept = { at: number; payload: unknown };

function ruleOf(schema: Record<string, unknown>): { type: string; rule: string } {
  const parts: string[] = [];
  // zod writes a union of bare types, such as a string or null, as one `type`
  // list, and any other union as anyOf.
  const type = Array.isArray(schema.enum)
    ? "string"
    : typeof schema.type === "string"
      ? schema.type
      : Array.isArray(schema.type)
        ? schema.type.map(String).join(" or ")
        : Array.isArray(schema.anyOf)
          ? (schema.anyOf as Record<string, unknown>[])
              .map((one) => String(one.type ?? one.const ?? "value"))
              .join(" or ")
          : "value";
  if (Array.isArray(schema.enum)) parts.push(`one of ${schema.enum.join(", ")}`);
  if (typeof schema.minLength === "number" && typeof schema.maxLength === "number")
    parts.push(`${schema.minLength} to ${schema.maxLength} characters`);
  else if (typeof schema.maxLength === "number")
    parts.push(`at most ${schema.maxLength} characters`);
  if (typeof schema.pattern === "string") parts.push(`matching ${schema.pattern}`);
  if (schema.type === "object" && schema.properties && typeof schema.properties === "object") {
    const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
    parts.push(
      `fields ${Object.keys(schema.properties)
        .map((name) => (required.has(name) ? name : `${name}?`))
        .join(", ")}`,
    );
  }
  return { type, rule: parts.join(" · ") };
}

function argumentsOf(channel: CoreInvokeChannel): {
  required: number;
  rows: { position: number; type: string; rule: string }[];
} {
  const schema = z.toJSONSchema(invokeContract[channel].request, { io: "input" }) as Record<
    string,
    unknown
  >;
  const items = Array.isArray(schema.prefixItems)
    ? (schema.prefixItems as Record<string, unknown>[])
    : [];
  const declared = (invokeContract[channel].request as unknown as { _zod: { def: unknown } })._zod
    .def as { items?: readonly { _zod: { optin?: string } }[] };
  let required = declared.items?.length ?? items.length;
  while (required > 0 && declared.items?.[required - 1]?._zod.optin === "optional") required -= 1;
  return {
    required,
    rows: items.map((item, index) => ({ position: index + 1, ...ruleOf(item) })),
  };
}

export function refusalOf(error: z.ZodError, channel: string, args: readonly unknown[]): string {
  const byArg = new Map<number, z.core.$ZodIssue[]>();
  const other: z.core.$ZodIssue[] = [];
  for (const issue of error.issues) {
    const [first, ...rest] = issue.path;
    if (typeof first === "number") {
      const list = byArg.get(first) ?? [];
      list.push({ ...issue, path: rest });
      byArg.set(first, list);
    } else {
      other.push(issue);
    }
  }
  const parts: string[] = [];
  for (const [index, issues] of byArg) {
    parts.push(
      zodRefusal(issues, {
        input: args[index],
        prefix: `argument ${index + 1}`,
      }),
    );
  }
  if (other.length > 0) parts.push(zodRefusal(other, { input: args }));
  return `${channel}: ${parts.join(" ")}`;
}

/**
 * What `api list` and `api show` answer for the requests a door reaches,
 * read from the published contract alone; a window's door lists its own.
 */
export function channelsAnswer(
  input: CaptainOpInput["captain.channels"],
  reached: readonly CoreInvokeChannel[],
): Record<string, unknown> {
  if (input.channel === undefined) {
    return {
      channels: reached.map((channel) => ({
        channel,
        effect: invokeContract[channel].effect,
        args: argumentsOf(channel).rows.length,
      })),
    };
  }
  const channel = input.channel as CoreInvokeChannel;
  if (!reached.includes(channel))
    throw new CaptainInvalid(
      `${input.channel} is not a request ${INFINITARY_COMMAND} reaches; list them with \`${INFINITARY_COMMAND} api list\``,
    );
  const { required, rows } = argumentsOf(channel);
  return { channel, effect: invokeContract[channel].effect, required, args: rows };
}

/** The requests a command run from a computer whose window controls this one reaches. */
export const RELAYED_CHANNELS: readonly CoreInvokeChannel[] =
  CORE_INVOKE_CHANNELS.filter(relayReaches);

/**
 * The arguments of one request as the contract takes them: counted, then
 * parsed, refusing in words that name the argument (exit 2).
 */
export function parsedArguments(channel: CoreInvokeChannel, given: unknown): never {
  const args = Array.isArray(given) ? given : [];
  const { required, rows } = argumentsOf(channel);
  if (args.length < required || args.length > rows.length)
    throw new CaptainInvalid(
      `${channel} takes ${required === rows.length ? required : `${required} to ${rows.length}`} argument${rows.length === 1 ? "" : "s"}, ${args.length} given`,
    );
  const parsed = invokeContract[channel].request.safeParse(args);
  if (!parsed.success) throw new CaptainInvalid(refusalOf(parsed.error, channel, args));
  return parsed.data as never;
}

type CommandInbox = Pick<Inbox, "on" | "kept" | "door"> & Partial<Pick<Inbox, "crewMay">>;

export type CommandDoorOptions = {
  channel: Pick<AxiChannel, "person">;
  dispatch: CoreDispatch;
  events: Pick<CoreEventBus, "subscribe">;
  /**
   * The inbox, whose switch is the command's and whose notes `note` drops,
   * and whose second switch, Let the crew run it, admits the crew's
   * programs; an inbox without that switch never admits them.
   */
  inbox: CommandInbox;
  /**
   * The app's own process: a program it started, directly or not, is the
   * crew's. This process unless named.
   */
  appPid?: number;
  /** The connected services' MCP server (docs/connector.md); none leaves `mcp` refused. */
  connector?: Pick<Connector, "handle" | "heard" | "pushed" | "listen" | "close">;
  /** The crewmate shell that started a process group, while its task is open (`ShellGroups`). */
  crewShell?: (group: number) => ShellGroup | undefined;
  now?: () => number;
};

export class CommandDoor {
  private readonly now: () => number;
  /** The pushes, numbered from a fresh epoch each run; kept only while the switch is on. */
  private readonly journal = new EventJournal(WATCH_KEPT);
  private readonly waiting = new Set<() => void>();
  private readonly detach: () => void;
  /**
   * The switch, read once and again on each Integrations push, which every
   * change to it sends at once, so an ordinary push reads no file.
   */
  private on: boolean;

  constructor(private readonly options: CommandDoorOptions) {
    this.now = options.now ?? Date.now;
    this.on = options.inbox.on;
    this.detach = options.events.subscribe((channel, payload) => {
      if (!watchSees(channel)) return;
      if (channel === "inf:integrations") this.on = options.inbox.on;
      // Off, a push is numbered and nothing is kept, so a cursor from before reloads.
      const { on } = this;
      if (channel === "inf:event") options.connector?.heard(payload);
      options.connector?.pushed(channel);
      this.journal.record(
        () => (on ? JSON.stringify({ at: this.now(), payload } satisfies Kept) : ""),
        channel,
        on,
      );
      // A waiting watch answers a change, or `reloaded` once the switch went off.
      for (const wake of [...this.waiting]) wake();
    });
  }

  /**
   * One request the local door admitted: refused when the crew asked and
   * the captain has not let the crew run the command, else, while the switch
   * is on, as the captain or with the crew's reach.
   */
  readonly serve = (request: IncomingMessage, response: ServerResponse): void => {
    void this.asker(request)
      .catch((): Asker => ({ refused: UNREAD }))
      .then((asker) => {
        const { inbox } = this.options;
        const tools: TaskTools | Refusal =
          "refused" in asker
            ? asker.refused
            : asker.crew && inbox.crewMay !== true
              ? {
                  refused: CREW_REFUSED,
                  help: inbox.on ? CREW_REFUSED_HELP : CREW_REFUSED_HELP_OFF,
                }
              : !inbox.on
                ? {
                    refused: INBOX_OFF_WORDS,
                    // Notes stay only while they are kept: never before the first
                    // turn-on, nor after Delete in Data (the captain's answer on F17).
                    help: inbox.kept
                      ? "Turn it on in Settings → Integrations; your saved notes stay"
                      : INBOX_OFF_HELP,
                  }
                : { captain: asker.crew ? this.crewTool : this.tool, inbox: inbox.door };
        // A program's plain JSON (docs/axi-commands.md, "Infinitary over HTTP"):
        // the same asker, switch and tools, answered without a command process.
        // Who the live feed names as its caller (docs/tool-activity.md).
        const caller = "crew" in asker && asker.crew ? CREW_CALLER : PERSON_CALLER;
        if (isJsonCommand(request)) return answerHttpCommand(request, response, tools, caller);
        return this.options.channel.person(request, response, tools, caller);
      });
  };

  /**
   * Who asked: the crew - a request carrying a task's key or the launcher's
   * crew mark, a program this app started, or one left in a crewmate
   * shell's group while its task is open - or the person; refused when the
   * system could not name the caller. A system the app cannot read callers
   * on leaves the launcher's mark, from a shell that carries a task's key,
   * as the only sign of the crew.
   */
  private asker(request: IncomingMessage): Promise<Asker> {
    const { crewShell } = this.options;
    return askerOf(request, {
      ...(this.options.appPid === undefined ? {} : { appPid: this.options.appPid }),
      ...(crewShell ? { shells: crewShell } : {}),
    });
  }

  /**
   * One operation of `infinitary-axi` run on another computer, sent over the
   * connection of the window that controls this first mate
   * (`inf:command:op`; docs/connection.md, "The window's own door"). It is
   * the captain at that computer: the inbox's switch applies as it does at
   * the local door, a request only reaches what that window may ask
   * (`relayReaches`), and what it changes is recorded as the command's.
   */
  async relay(op: CommandRelayOp, input: Record<string, unknown>): Promise<CommandRelayAnswer> {
    const { inbox } = this.options;
    if (!inbox.on)
      return {
        ok: false,
        invalid: false,
        text: INBOX_OFF_WORDS,
      };
    try {
      switch (op) {
        case "captain.request":
          return {
            ok: true,
            data: await this.request(
              input as CaptainOpInput["captain.request"],
              false,
              relayReaches,
            ),
          };
        case "captain.watch":
          return { ok: true, data: await this.watch(input as CaptainOpInput["captain.watch"]) };
        case "captain.connector":
          return {
            ok: true,
            data: await this.connect(input as CaptainOpInput["captain.connector"]),
          };
        case "inbox.note": {
          const { text, requestId, source } = input as InboxOpInput["inbox.note"];
          return {
            ok: true,
            data: {
              ...inbox.door.note({
                text: String(text ?? ""),
                ...(typeof requestId === "string" ? { requestId } : {}),
                ...(typeof source === "string" ? { source } : {}),
              }),
            },
          };
        }
        case "inbox.receipts": {
          const { after } = input as InboxOpInput["inbox.receipts"];
          return {
            ok: true,
            data: { ...inbox.door.receipts(Number.isInteger(after) ? after : 0) },
          };
        }
      }
    } catch (error) {
      return {
        ok: false,
        invalid: error instanceof CaptainInvalid,
        text: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /** The app quits: nothing more is kept, and a waiting watch or listen answers now. */
  close(): void {
    this.detach();
    for (const wake of [...this.waiting]) wake();
    this.options.connector?.close();
  }

  private readonly tool: CaptainTool = {
    "captain.request": (input) => this.request(input, false),
    "captain.channels": async (input) => this.channels(input, false),
    "captain.watch": (input) => this.watch(input),
    "captain.connector": async (input) => this.connect(input),
    "captain.connector-listen": async (input) => this.listen(input),
  };

  /**
   * The crew's reach, once the captain lets the crew run the command: reads,
   * `watch` and the inbox alone. A connected service's MCP line and its listen
   * are refused, since they would act and read with that service's grants.
   */
  private readonly crewTool: CaptainTool = {
    "captain.request": (input) => this.request(input, true),
    "captain.channels": async (input) => this.channels(input, true),
    "captain.watch": (input) => this.watch(input),
    "captain.connector": async () => {
      // i18n-exempt: a terminal command's answer, never shown in the window
      throw new Error(crewChangeRefused("A connected service's line"));
    },
    "captain.connector-listen": async () => {
      // i18n-exempt: a terminal command's answer, never shown in the window
      throw new Error(crewChangeRefused("A connected service's listen"));
    },
  };

  private async request(
    input: CaptainOpInput["captain.request"],
    crew = false,
    reaches: (channel: CoreInvokeChannel) => boolean = commandReaches,
  ): Promise<Record<string, unknown>> {
    const channel = String(input.channel ?? "") as CoreInvokeChannel;
    if (!Object.hasOwn(invokeContract, channel) || !CORE_INVOKE_CHANNELS.includes(channel))
      throw new CaptainInvalid(`${channel || "That"} is not a request of the published contract`);
    if (!reaches(channel))
      throw new Error(
        invokeContract[channel].reach === "work"
          ? `${channel} is asked only by a computer that runs work.`
          : commandReaches(channel)
            ? `${channel} is asked only on the computer this first mate runs on.`
            : `${channel} is answered only in the window.`,
      );
    if (crew && !crewReaches(channel)) throw new Error(crewChangeRefused(channel));
    const parsed = parsedArguments(channel, input.args);
    const value = await asTheCommand(() =>
      this.options.dispatch(channel, parsed, { kind: "captain" }),
    );
    return { value: value as unknown };
  }

  private async connect(
    input: CaptainOpInput["captain.connector"],
  ): Promise<Record<string, unknown>> {
    const { connector } = this.options;
    if (!connector) throw new Error("Services cannot connect to this Infinitary.");
    return {
      line: await connector.handle(input.service, input.line, {
        ...(typeof input.session === "string" ? { session: input.session } : {}),
        ...(typeof input.abilities === "string" ? { abilities: input.abilities } : {}),
        ...(typeof input.grants === "string" ? { grants: input.grants } : {}),
      }),
    };
  }

  private async listen(
    input: CaptainOpInput["captain.connector-listen"],
  ): Promise<Record<string, unknown>> {
    const { connector } = this.options;
    if (!connector) throw new Error("Services cannot connect to this Infinitary.");
    return connector.listen(String(input.service ?? ""), {
      session: String(input.session ?? ""),
      ...(typeof input.since === "string" ? { since: input.since } : {}),
      waitMs: Number(input.waitMs) || 0,
      ...(input.end === true ? { end: true } : {}),
    });
  }

  private channels(
    input: CaptainOpInput["captain.channels"],
    crew: boolean,
  ): Record<string, unknown> {
    return channelsAnswer(input, crew ? CREW_CHANNELS : COMMAND_CHANNELS);
  }

  private async watch(input: CaptainOpInput["captain.watch"]): Promise<Record<string, unknown>> {
    const { journal } = this;
    const wanted = input.channels && input.channels.length > 0 ? new Set(input.channels) : null;
    const matches = (entry: JournalEntry) => !wanted || wanted.has(entry.channel);
    let from = journal.seq;
    let reloaded = false;
    if (input.after !== undefined) {
      const split = input.after.lastIndexOf("-");
      const cursor = {
        epoch: input.after.slice(0, split),
        seq: Number(input.after.slice(split + 1)),
      };
      if (split > 0 && Number.isInteger(cursor.seq) && journal.since(cursor) !== null)
        from = cursor.seq;
      else reloaded = true;
    }
    // Null once the switch went off or the kept bytes passed the cursor: a reload.
    const after = () => journal.since({ epoch: journal.epoch, seq: from });
    const waits = () => {
      const due = after();
      return due !== null && !due.some(matches);
    };
    if (!reloaded && waits()) {
      const waitMs = Math.max(0, Math.min(WATCH_WAIT_CEILING_MS, Number(input.waitMs) || 0));
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          this.waiting.delete(check);
          resolve();
        };
        const check = () => {
          if (!waits()) done();
        };
        const timer = setTimeout(done, waitMs);
        this.waiting.add(check);
      });
    }
    let due = after();
    if (due === null) {
      reloaded = true;
      from = journal.seq;
      due = [];
    }
    const page = due.filter(matches).slice(0, WATCH_PAGE);
    const last =
      page.length === WATCH_PAGE
        ? (page.at(-1)?.seq ?? journal.seq)
        : (due.at(-1)?.seq ?? Math.max(from, journal.seq));
    return {
      ...(reloaded ? { reloaded: true } : {}),
      cursor: `${journal.epoch}-${last}`,
      changes: page.map((entry) => {
        const kept = JSON.parse(entry.frame) as Kept;
        const text = JSON.stringify(kept.payload) ?? "null";
        return {
          cursor: `${journal.epoch}-${entry.seq}`,
          channel: entry.channel,
          at: new Date(kept.at).toISOString(),
          ...(input.full
            ? { payload: kept.payload }
            : {
                summary:
                  text.length > SUMMARY_CHARS
                    ? `${cutText(text, SUMMARY_CHARS)}… (${text.length - SUMMARY_CHARS} more characters)`
                    : text,
              }),
        };
      }),
      more: due.filter(matches).length > page.length,
    };
  }
}

/**
 * Binds the connector's tools to the core's own requests, asked as the
 * captain (docs/connector.md). Until it runs, every tool that reads the
 * contract answers that Infinitary is still starting, so a home that serves
 * the connector without this door binds it here too.
 */
export function bindConnector(core: {
  dispatch: CoreDispatch;
  services: { connector?: Connector };
}): void {
  // A window's own setting carries the actor a panel's change there does, so the catalog checks it alike.
  core.services.connector?.bind((name, args, window, actor) =>
    core.dispatch(
      name as CoreInvokeChannel,
      args as never,
      actor ?? { kind: "captain", ...(window ? { window } : {}) },
    ),
  );
}

/**
 * The door a booted core's connection serves at `COMMAND_PATH`, or none
 * when the core has no command process to run it in. The app and the
 * command's own tests open it here, so both serve the same door.
 */
export function openCommandDoor(
  core: {
    dispatch: CoreDispatch;
    events: Pick<CoreEventBus, "subscribe">;
    services: {
      taskCommands?: Pick<AxiChannel, "person">;
      integrationInbox: CommandInbox;
      shellGroups?: Pick<ShellGroups, "of">;
      connector?: Connector;
      commandRelay?: Pick<CommandRelay, "use">;
    };
  },
  options: Pick<CommandDoorOptions, "appPid"> = {},
): CommandDoor | undefined {
  const channel = core.services.taskCommands;
  const groups = core.services.shellGroups;
  const connector = core.services.connector;
  bindConnector(core);
  const door = channel
    ? new CommandDoor({
        ...(connector ? { connector } : {}),
        channel,
        dispatch: core.dispatch,
        events: core.events,
        inbox: core.services.integrationInbox,
        ...(groups ? { crewShell: (group: number) => groups.of(group) } : {}),
        ...options,
      })
    : undefined;
  if (door) core.services.commandRelay?.use(door);
  return door;
}
