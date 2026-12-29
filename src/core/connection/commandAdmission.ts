import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * The refusals a command's request meets before it is read, shared by the
 * first mate's local door and a window app's own door: no web page, only
 * a POST (or a GET, which lists what the door's HTTP requests reach), and
 * only the door's current key. Answered as the launcher reads an answer,
 * with the code it prints, or as JSON to a request of the door's HTTP
 * surface (docs/axi-commands.md, "Infinitary over HTTP").
 */
// i18n-exempt: a terminal answer to the command, never a screen
const WORDS = {
  page: "No web page reaches this door.",
  method: "The command posts its request.",
  key: "This key opens nothing now: Infinitary started again since it was read.",
} as const;

/**
 * Whether the request is one of the door's HTTP surface rather than the
 * launcher's: a GET, or a POST whose body is JSON. The launcher always posts
 * form fields, so the two never meet.
 */
export function isJsonCommand(request: IncomingMessage): boolean {
  if (request.method === "GET") return true;
  const type = request.headers["content-type"];
  return (
    typeof type === "string" && type.split(";")[0]?.trim().toLowerCase() === "application/json"
  );
}

/** One JSON answer of the door's HTTP surface. */
export function writeJson(
  response: ServerResponse,
  status: number,
  body: Record<string, unknown>,
): void {
  // i18n-exempt: a header, never a screen
  response
    .writeHead(status, { "content-type": "application/json; charset=utf-8" })
    .end(`${JSON.stringify(body)}\n`);
}

/** Whether the request was refused, and so answered. */
export function refusedCommand(
  request: IncomingMessage,
  response: ServerResponse,
  admitted: boolean,
): boolean {
  const refusal =
    request.headers.origin !== undefined
      ? ([403, WORDS.page] as const)
      : request.method !== "POST" && request.method !== "GET"
        ? ([405, WORDS.method] as const)
        : !admitted
          ? ([401, WORDS.key] as const)
          : null;
  if (!refusal) return false;
  request.resume();
  if (isJsonCommand(request)) {
    // i18n-exempt: a header, never a screen
    response.setHeader("Connection", "close");
    writeJson(response, refusal[0], { ok: false, error: refusal[1], code: "NO_CHANNEL" });
    return true;
  }
  // i18n-exempt: a terminal answer to the command, never a screen
  response
    .writeHead(refusal[0], { "content-type": "text/plain; charset=utf-8", Connection: "close" })
    .end(`1\nerror: ${refusal[1]}\ncode: NO_CHANNEL\n`);
  return true;
}
