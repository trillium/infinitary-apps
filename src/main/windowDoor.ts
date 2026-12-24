import { constants as cryptoConstants } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { type AxiChannel, CaptainInvalid, type CaptainTool } from "@core/axi/channel";
import {
  askerOf,
  channelsAnswer,
  INBOX_OFF_HELP,
  INBOX_OFF_WORDS,
  parsedArguments,
  RELAYED_CHANNELS,
  type Refusal,
  UNREAD,
} from "@core/axi/commandDoor";
import { answerHttpCommand } from "@core/axi/httpCommands";
import type { CaptainOpInput, InboxOpInput } from "@core/axi/protocol";
import { isJsonCommand, refusedCommand, writeJson } from "@core/connection/commandAdmission";
import { type OpenLocalDoor, openLocalDoor } from "@core/connection/localDoor";
import { createKeyIdentity } from "@core/devices/identity";
import { INFINITARY_COMMAND } from "@core/integrations/commandWords";
import type { ShellGroup } from "@core/placed/shellGroups";
import type { ViewWindows } from "@core/viewWindows";
import type { windowRunChannels } from "@core/windowRunChannels";
import {
  COMMAND_RELAY_WORDS,
  type CommandRelayAnswer,
  type CommandRelayOp,
} from "@shared/commandRelay";
import { COMMAND_PATH } from "@shared/connection";
import type { WindowRunAnswer, WindowRunAsk } from "@shared/windowRun";
import { BROWSER_SCREEN, HERE_SCREEN } from "@shared/windowRun";
import { askOf } from "./windowRuns";

type OwnScreenChannels = ReturnType<typeof windowRunChannels>;

// i18n-exempt: a terminal command's answer, never shown in the window
const LISTEN_NOT_RELAYED = `A connected program hears its resources' updates only through ${INFINITARY_COMMAND} on the first mate's own computer; from this one it reads a resource again to see a change.`;

/** What a crew program is told here: this door never admits it, whatever the first mate's switches say. */
export const WINDOW_CREW_REFUSED = `${INFINITARY_COMMAND} is for you, and a program Infinitary started asked on a computer that only controls a first mate, which never lets the crew run it, so nothing was sent.`; // i18n-exempt: a terminal command's answer, never shown in the window

/**
 * The door `infinitary-axi` enters through on a computer whose window
 * controls a first mate elsewhere (docs/connection.md, "The window's own
 * door"; docs/axi-commands.md). The first mate's own computer opens the
 * connection's local door; this process has no connection of that kind, so
 * the window opens one of its own: the same folder, the same three files,
 * the same pinned TLS 1.3 and key header, so the launcher reads it
 * unchanged.
 *
 * It runs each command in a command process of its own, as the first mate's
 * door does (`AxiChannel.person`), so every verb prints the same words. The
 * operations that reach this computer's own screens (`window run`,
 * `window commands` and the window run `card open --newest` sends, here or
 * for the browser page) are answered by this
 * window's own program; the listing of requests is read from the contract;
 * and every other operation goes to the first mate over the window's
 * connection, as the captain at this computer (`inf:command:op`).
 *
 * The crew never uses it: a program this app started, or one the computer's
 * work run started, which is where its crewmates run, is refused.
 */

export type WindowDoorOptions = {
  /** The local door's folder (`paths.localDoorDir`). */
  dir: string;
  /** Runs one command in a process of its own. */
  channel: Pick<AxiChannel, "person">;
  /** This window's own program, which answers a window command for this computer. */
  windowRuns: (ask: WindowRunAsk) => Promise<WindowRunAnswer>;
  /** One operation, sent to the first mate over the window's connection. */
  relay: (op: CommandRelayOp, input: Record<string, unknown>) => Promise<CommandRelayAnswer>;
  /** Whether a main window is open to answer. */
  windowOpen: () => boolean;
  /** The computer's work run, whose programs are the crew's; none while it is not running. */
  workRun?: () => number | null;
  /** This app's own process, whose programs are the crew's. */
  appPid?: number;
  /** The groups a crewmate's shell on this computer left, read afresh at each request. */
  shells?: () => (group: number) => ShellGroup | undefined;
  /**
   * Whether the command's switch in Settings, Integrations, is on, as the
   * first mate last said; null until it has said, and nothing runs unasked.
   */
  commandOn: () => boolean | null;
};

/** The name its key's certificate carries, which the launcher never reads: it pins the key. */
// i18n-exempt: a certificate name no screen shows
const DOOR_NAME = "Infinitary window door";

/** Whether the ask names this computer's own screen: none, `here` or the browser page it serves. */
function isOwnScreen(on: unknown): boolean {
  if (on === undefined || on === null) return true;
  if (typeof on !== "string") return false;
  const word = on.trim().toLowerCase();
  return word === HERE_SCREEN || word === BROWSER_SCREEN;
}

/** The requests this window answers itself: its own screens' window commands. */
function localWindowAsk(channel: string, args: readonly unknown[]): boolean {
  if (channel === "inf:window:run") return isOwnScreen(args[2]);
  if (channel === "inf:window:commands") return isOwnScreen(args[0]);
  return false;
}

/** The first mate's refusal as the command prints it: exit 2 for an ask the contract refuses. */
function throwRefusal(answer: Extract<CommandRelayAnswer, { ok: false }>): never {
  throw answer.invalid ? new CaptainInvalid(answer.text) : new Error(answer.text);
}

export class WindowDoor {
  private constructor(
    private readonly options: WindowDoorOptions,
    private readonly server: Server,
    private readonly door: OpenLocalDoor,
  ) {}

  /** Opens the listener and writes the door's files; a failure leaves no folder behind. */
  static async open(options: WindowDoorOptions): Promise<WindowDoor> {
    const identity = createKeyIdentity(DOOR_NAME);
    let door: WindowDoor | undefined;
    const server = createServer(
      {
        key: identity.key,
        cert: identity.cert,
        secureOptions: cryptoConstants.SSL_OP_NO_TICKET,
        minVersion: "TLSv1.3",
        handshakeTimeout: 10_000,
      },
      (request, response) => {
        if (!door) {
          request.resume();
          response.writeHead(503).end();
          return;
        }
        door.handle(request, response);
      },
    );
    server.headersTimeout = 10_000;
    server.requestTimeout = 10_000;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen({ host: "127.0.0.1", port: 0 }, () => {
        server.off("error", reject);
        resolve();
      });
    });
    const { port } = server.address() as AddressInfo;
    let opened: OpenLocalDoor;
    try {
      opened = openLocalDoor(options.dir, `127.0.0.1:${port}`, identity.cert, undefined, true);
    } catch (error) {
      server.close();
      throw error;
    }
    door = new WindowDoor(options, server, opened);
    return door;
  }

  /** The folder goes first, so nothing answers with the key; then the listener stops. */
  close(): void {
    this.door.close();
    this.server.close();
    this.server.closeAllConnections();
  }

  private handle(request: IncomingMessage, response: ServerResponse): void {
    const path = new URL(request.url ?? "/", "https://window").pathname;
    if (path !== COMMAND_PATH) {
      request.resume();
      response.writeHead(404, { Connection: "close" }).end();
    } else if (!refusedCommand(request, response, this.door.admits(request))) {
      void this.serve(request, response);
    }
  }

  private async serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const refusal = await this.refusal(request);
    if (refusal === "no-window") {
      request.resume();
      if (isJsonCommand(request)) {
        writeJson(response, 503, {
          ok: false,
          error: COMMAND_RELAY_WORDS.notOpen,
          code: "NO_CHANNEL",
        });
        return;
      }
      // i18n-exempt: a terminal answer to the command, which the first mate's own door words the same way
      response
        .writeHead(200, { "content-type": "text/plain; charset=utf-8" })
        .end(`1\nerror: ${COMMAND_RELAY_WORDS.notOpen}\ncode: NO_CHANNEL\n`);
      return;
    }
    const tools: Parameters<AxiChannel["person"]>[2] = refusal ?? {
      captain: this.tool,
      inbox: {
        note: (input) => this.inbox("inbox.note", input),
        receipts: (after) => this.inbox("inbox.receipts", { after }),
        // The old name's last use is the first mate's record, which this door never writes.
        oldNameRan: () => {},
      },
    };
    // A program's plain JSON (docs/axi-commands.md, "Infinitary over HTTP"): the same tools.
    if (isJsonCommand(request)) await answerHttpCommand(request, response, tools);
    else await this.options.channel.person(request, response, tools);
  }

  /**
   * What stops a request: no window to answer, the crew asking, a caller the
   * system could not name, or the command's switch off or not yet heard.
   */
  private async refusal(request: IncomingMessage): Promise<"no-window" | Refusal | undefined> {
    if (!this.options.windowOpen()) return "no-window";
    const workRun = this.options.workRun?.() ?? null;
    const asker = await askerOf(request, {
      ...(this.options.appPid === undefined ? {} : { appPid: this.options.appPid }),
      ...(workRun === null ? {} : { alsoPids: [workRun] }),
      ...(this.options.shells ? { shells: this.options.shells() } : {}),
    }).catch((): { refused: Refusal } => ({ refused: UNREAD }));
    if ("refused" in asker) return asker.refused;
    // Let the crew run it is the first mate's switch, which this door does not follow.
    if (asker.crew) return { refused: WINDOW_CREW_REFUSED };
    const on = this.options.commandOn();
    if (on === null) return { refused: COMMAND_RELAY_WORDS.noFirstMate };
    return on ? undefined : { refused: INBOX_OFF_WORDS, help: INBOX_OFF_HELP };
  }

  /**
   * This computer's own screens' window commands, answered as the first mate's core answers them. Loaded at the
   * first such command, so the window's main process loads no core module at its start (window-loads-no-core).
   */
  private ownScreenChannels: Promise<OwnScreenChannels> | undefined;
  private ownScreen(): Promise<OwnScreenChannels> {
    this.ownScreenChannels ??= import("@core/windowRunChannels").then(({ windowRunChannels }) =>
      windowRunChannels(
        {
          ask: async (_window, channel, args) => ({
            result: await this.options.windowRuns(askOf(channel as "inf:window:run", args)),
          }),
        } as Pick<ViewWindows, "ask"> as ViewWindows,
        { devices: () => [], ownName: () => "" },
      ),
    );
    return this.ownScreenChannels;
  }

  private async relayed(
    op: CommandRelayOp,
    input: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const answer = await this.options.relay(op, input).catch((error: unknown) => {
      throw new Error(
        error instanceof Error && error.message ? error.message : COMMAND_RELAY_WORDS.noFirstMate,
      );
    });
    if (!answer.ok) throwRefusal(answer);
    return answer.data;
  }

  private async inbox(
    op: "inbox.note" | "inbox.receipts",
    input: InboxOpInput[typeof op] | object,
  ) {
    return this.relayed(op, input as Record<string, unknown>) as never;
  }

  private readonly tool: CaptainTool = {
    "captain.request": async (input: CaptainOpInput["captain.request"]) => {
      const given = Array.isArray(input.args) ? input.args : [];
      if (
        (input.channel === "inf:window:run" || input.channel === "inf:window:commands") &&
        localWindowAsk(input.channel, given)
      ) {
        // Counted and parsed as the first mate's door does, before the window hears anything.
        const args = parsedArguments(input.channel, given) as unknown[];
        const screen = await this.ownScreen();
        const value =
          input.channel === "inf:window:run"
            ? await screen["inf:window:run"](
                ...(args as Parameters<OwnScreenChannels["inf:window:run"]>),
              )
            : await screen["inf:window:commands"](
                ...(args as Parameters<OwnScreenChannels["inf:window:commands"]>),
              );
        return { value: value as unknown };
      }
      return this.relayed("captain.request", input);
    },
    "captain.channels": async (input) => channelsAnswer(input, RELAYED_CHANNELS),
    "captain.watch": (input) => this.relayed("captain.watch", input),
    "captain.connector": (input) => this.relayed("captain.connector", input),
    // The relay carries no listen, so a program here reads its resources again to see a change.
    "captain.connector-listen": async () => {
      throw new Error(LISTEN_NOT_RELAYED);
    },
  };
}
