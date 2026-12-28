import type { IncomingMessage, ServerResponse } from "node:http";
import { writeJson } from "../connection/commandAdmission";
import { PERSON_CALLER, recordHttpCommand } from "../toolActivity/toolActivity";
import { CaptainInvalid, type TaskTools } from "./channel";

/**
 * Infinitary over HTTP (docs/axi-commands.md, "Infinitary over HTTP"): the
 * door that `infinitary-axi` enters through also answers plain JSON, so a
 * program reaches every core request the command reaches without a shell.
 *
 * - `POST /command` with a JSON body is one request as a view sends it on
 *   its socket, an `invoke` frame: `{ "channel": "inf:...", "args": [...] }`,
 *   optionally with the frame's `t: "invoke"` and an `id` the answer echoes.
 *   It answers as the socket's `result` does: `{ "ok": true, "value": ... }`
 *   or `{ "ok": false, "error": "...", "code": "..." }`.
 * - `GET /command` lists every request a POST reaches, each with its effect
 *   and how many arguments it takes; `GET /command?channel=inf:...` names one
 *   request's arguments, read from the published contract.
 *
 * Nothing here decides who asked or what they reach: the door has already
 * refused a web page and a wrong key (`refusedCommand`), told the crew from
 * the person and read the inbox's switch, and the captain's tool it hands
 * over counts, parses and sends each request exactly as the terminal
 * command's `api` verb does (`CommandDoor`, or a window app's `WindowDoor`).
 */

/** The longest body a request takes, as the launcher's form fields are bounded. */
export const HTTP_COMMAND_MAX_BYTES = 1024 * 1024;

// i18n-exempt: an answer to a program over HTTP, never shown in the window
const WORDS = {
  noCommand: "This door runs no command.",
  tooLong: "The request is longer than 1 MiB.",
  unread: "The request's body could not be read.",
  notJson: "The request's body is not JSON.",
  notObject:
    'The body is one request as an object: {"channel": "inf:...", "args": [...]}. List them with GET /command.',
  noChannel: 'The request names no "channel". List them with GET /command.',
  notArgs: '"args" is a list of the request\'s arguments, in order.',
  notId: '"id" is a number or a string of at most 64 characters.',
  notInvoke: '"t" is "invoke" where it is given.',
} as const;

/** A refusal `CommandDoor` or `WindowDoor` hands over in place of tools. */
type Refused = { refused: string; help?: string };

type Id = number | string;

function failed(
  response: ServerResponse,
  status: number,
  error: string,
  code: string,
  extra: { id?: Id; help?: string } = {},
): void {
  writeJson(response, status, {
    ...(extra.id === undefined ? {} : { id: extra.id }),
    ok: false,
    error,
    code,
    ...(extra.help ? { help: extra.help } : {}),
  });
}

/** What the captain's tool threw: a malformed ask (400) or the app's own refusal (422). */
function threw(response: ServerResponse, error: unknown, id?: Id): void {
  const words = error instanceof Error ? error.message : String(error);
  if (error instanceof CaptainInvalid)
    failed(response, 400, words, "VALIDATION_ERROR", id === undefined ? {} : { id });
  else failed(response, 422, words, "REFUSED", id === undefined ? {} : { id });
}

/** The body as text, or why there is none: too long, or a request that failed. */
function readBody(request: IncomingMessage): Promise<string | "too-long" | "failed"> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > HTTP_COMMAND_MAX_BYTES) over = true;
      else chunks.push(chunk);
    });
    request.once("end", () => resolve(over ? "too-long" : Buffer.concat(chunks).toString("utf8")));
    request.once("error", () => resolve("failed"));
  });
}

/** One `invoke` frame read from a body, or the words that refuse it. */
export function invokeOf(
  body: unknown,
): { channel: string; args: unknown[]; id?: Id } | { invalid: string; id?: Id } {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return { invalid: WORDS.notObject };
  const frame = body as Record<string, unknown>;
  const id = frame.id;
  const validId =
    id === undefined ||
    (typeof id === "number" && Number.isInteger(id) && id >= 0) ||
    (typeof id === "string" && id.length > 0 && id.length <= 64);
  if (!validId) return { invalid: WORDS.notId };
  const echo = id === undefined ? {} : { id: id as Id };
  if (frame.t !== undefined && frame.t !== "invoke") return { invalid: WORDS.notInvoke, ...echo };
  if (typeof frame.channel !== "string" || frame.channel.length === 0)
    return { invalid: WORDS.noChannel, ...echo };
  if (frame.args !== undefined && !Array.isArray(frame.args))
    return { invalid: WORDS.notArgs, ...echo };
  return { channel: frame.channel, args: (frame.args as unknown[] | undefined) ?? [], ...echo };
}

/**
 * Answers one request of the door's HTTP surface with the tools the door
 * handed over, or the refusal it handed over instead (403).
 */
export async function answerHttpCommand(
  request: IncomingMessage,
  response: ServerResponse,
  tools: TaskTools | Refused,
  caller = PERSON_CALLER,
): Promise<void> {
  if ("refused" in tools) {
    request.resume();
    failed(response, 403, tools.refused, "REFUSED", tools.help ? { help: tools.help } : {});
    return;
  }
  const captain = tools.captain;
  if (!captain) {
    request.resume();
    failed(response, 403, WORDS.noCommand, "NO_TOOL");
    return;
  }
  if (request.method === "GET") {
    request.resume();
    const asked = new URL(request.url ?? "/", "https://door").searchParams.get("channel");
    try {
      if (asked === null) {
        const listed = await captain["captain.channels"]({});
        writeJson(response, 200, { ok: true, actions: listed.channels ?? [] });
      } else {
        const one = await captain["captain.channels"]({ channel: asked });
        writeJson(response, 200, { ok: true, action: one });
      }
    } catch (error) {
      threw(response, error);
    }
    return;
  }
  const body = await readBody(request);
  if (body === "too-long") return failed(response, 413, WORDS.tooLong, "VALIDATION_ERROR");
  if (body === "failed") return failed(response, 400, WORDS.unread, "VALIDATION_ERROR");
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return failed(response, 400, WORDS.notJson, "VALIDATION_ERROR");
  }
  const invoke = invokeOf(parsed);
  if ("invalid" in invoke)
    return failed(
      response,
      400,
      invoke.invalid,
      "VALIDATION_ERROR",
      invoke.id === undefined ? {} : { id: invoke.id },
    );
  const started = Date.now();
  const shown = { caller, channel: invoke.channel, args: invoke.args, started };
  try {
    const answer = await captain["captain.request"]({
      channel: invoke.channel,
      args: invoke.args,
    });
    recordHttpCommand({ ...shown, ok: true, returned: answer.value });
    writeJson(response, 200, {
      ...(invoke.id === undefined ? {} : { id: invoke.id }),
      ok: true,
      value: answer.value,
    });
  } catch (error) {
    recordHttpCommand({ ...shown, ok: false, returned: error });
    threw(response, error, invoke.id);
  }
}
