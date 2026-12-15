import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * The refusals a command's request meets before it is read, shared by the
 * first mate's local door and a window app's own door: no web page, only
 * a POST, and only the door's current key. Answered as the launcher reads an
 * answer, with the code it prints.
 */
// i18n-exempt: a terminal answer to the command, never a screen
const WORDS = {
  page: "No web page reaches this door.",
  method: "The command posts its request.",
  key: "This key opens nothing now: Infinitary started again since it was read.",
} as const;

/** Whether the request was refused, and so answered. */
export function refusedCommand(
  request: IncomingMessage,
  response: ServerResponse,
  admitted: boolean,
): boolean {
  const refusal =
    request.headers.origin !== undefined
      ? ([403, WORDS.page] as const)
      : request.method !== "POST"
        ? ([405, WORDS.method] as const)
        : !admitted
          ? ([401, WORDS.key] as const)
          : null;
  if (!refusal) return false;
  request.resume();
  // i18n-exempt: a terminal answer to the command, never a screen
  response
    .writeHead(refusal[0], { "content-type": "text/plain; charset=utf-8", Connection: "close" })
    .end(`1\nerror: ${refusal[1]}\ncode: NO_CHANNEL\n`);
  return true;
}
