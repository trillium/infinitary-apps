import {
  type AssistantMessage,
  type AssistantMessageEvent,
  isContextOverflow,
} from "@earendil-works/pi-ai";
import { customPiModel } from "./customApiModels";
import { PI_TIMEOUT_MS, restoreUnknownUsage, validateReply } from "./customApiPi";
import { CustomApiError } from "./customApiPolicy";
import { type CustomGeneration, customPictureBytes } from "./customApiProtocol";
import type { CustomApiTransport, OllamaOperation } from "./customApiTransport";
import {
  type OllamaProfile,
  OllamaSetupError,
  ollamaVersionKeepsPrompt,
  prepareOllama,
} from "./ollamaProfile";
import { endedOutOfRoom, LOCAL_OUTPUT_TOKENS, ollamaStream } from "./ollamaStream";
import { reportedCounts, reportedCountsOf } from "./usagePresence";

// The owner's file takes the fork's failure facts through its one import of this file,
// so they add no line of their own there (`customApiAccounts.ts`).
export { failureFaults as faults } from "./fork_customReplyFault";

/**
 * A custom connection whose server answers as Ollama runs on Ollama's native
 * API (`ollamaProfile.ts`, `ollamaStream.ts`) through the connection's one
 * guarded transport: the same approved destination, checked DNS answers,
 * credential and bounds as every other request. Ollama's `/v1` route ignores
 * the window and truncation controls; native chat sends `truncate:false` and
 * `shift:false`, so an oversized prompt fails instead of being cut.
 */

/** The output a native line may ask for, as the first mate's seat caps it. */
export const CUSTOM_OLLAMA_OUTPUT = LOCAL_OUTPUT_TOKENS;
/** `prepareOllama` and `ollamaStream` build URLs from this; the adapter reads only the operation off their path. */
const PLACEHOLDER = { baseUrl: "http://ollama.invalid/v1", apiKey: "" };

/**
 * A `fetch` over the transport for the two native modules. The URL they build
 * only names the operation: the host is never read, so nothing can reach an
 * address the connection did not approve. A status Ollama's own setup reads
 * (a missing model, a server without the native API) comes back as a response,
 * every other refusal as the transport's own error.
 */
export function ollamaFetch(
  transport: CustomApiTransport,
  options: {
    context?: number;
    pictureBytes?: number;
    /** The caller's cancel or bound, joined with each request's own. */
    signal?: AbortSignal;
    remember?: (error: CustomApiError) => void;
  } = {},
): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const name = url.pathname.split("/api/").at(-1) ?? "";
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? init.body : undefined;
    let operation: OllamaOperation;
    if (name === "chat") {
      let empty = false;
      try {
        const parsed = JSON.parse(body ?? "") as { messages?: unknown };
        empty = Array.isArray(parsed.messages) && parsed.messages.length === 0;
      } catch {
        throw new CustomApiError("malformed");
      }
      operation = empty ? "ollama/load" : "ollama/chat";
    } else if (["version", "tags", "ps", "show", "create"].includes(name)) {
      operation = `ollama/${name}` as OllamaOperation;
    } else if (name === "delete" && method === "DELETE") operation = "ollama/delete";
    else throw new CustomApiError("address");
    try {
      return await transport.request(
        operation,
        body,
        AbortSignal.any(
          [init?.signal, options.signal].filter((part): part is AbortSignal => !!part),
        ),
        options.context,
        options.pictureBytes,
      );
    } catch (error) {
      if (!(error instanceof CustomApiError)) throw error;
      if (operation !== "ollama/chat") {
        // The probe of a server without the native API: not found, not allowed, or not JSON.
        if (operation === "ollama/version" && ["not-found", "malformed"].includes(error.category))
          return new Response(null, { status: 404 });
        if (error.status !== undefined && ["not-found", "server"].includes(error.category))
          return new Response(null, { status: error.status });
      }
      options.remember?.(error);
      throw error;
    }
  };
}

/**
 * Whether the server answers as Ollama, and whether its version keeps a prompt
 * whole. Nothing but a native version answer says so; any other reply, or none,
 * leaves the connection on its Chat Completions path. "other" is a definite
 * answer that this is not Ollama; undefined is no answer (not running, asleep,
 * a 5xx, a refused token), which settles nothing.
 */
export async function detectOllama(
  transport: CustomApiTransport,
  signal?: AbortSignal,
): Promise<{ version: string; native: boolean } | "other" | undefined> {
  let response: Response;
  try {
    response = await ollamaFetch(transport)(`${PLACEHOLDER.baseUrl}/api/version`, { signal });
  } catch (error) {
    if (signal?.aborted) throw new CustomApiError("cancelled");
    if (error instanceof CustomApiError && error.category === "closed") throw error;
    return undefined;
  }
  // Only a definite non-Ollama reply is "other"; any other failure is no answer.
  if (response.status === 404) return "other";
  if (!response.ok) return undefined;
  const identity = (await response.json().catch(() => ({}))) as { version?: unknown };
  if (typeof identity.version !== "string" || !/^\d+\.\d+\.\d+/.test(identity.version))
    return "other";
  return { version: identity.version, native: ollamaVersionKeepsPrompt(identity.version) };
}

/** What a refused model's issue is called on the wire; `tools` and `prepare` keep the existing words. */
function refusal(error: unknown): CustomApiError {
  if (error instanceof CustomApiError) return error;
  if (!(error instanceof OllamaSetupError)) return new CustomApiError("server");
  if (error.issue === "tools") return new CustomApiError("incompatible");
  if (error.issue === "prepare") return new CustomApiError("server");
  const none = [undefined, undefined, undefined, undefined, undefined, undefined] as const;
  return new CustomApiError("incompatible", undefined, ...none, error.issue);
}

/**
 * The model's app-owned context alias, ready and admitted by the server:
 * the smaller of 65,536 and the model's trained window, resident in graphics
 * memory. A conflicting alias is refused, never overwritten.
 */
export async function prepareCustomOllama(
  transport: CustomApiTransport,
  model: string,
  signal?: AbortSignal,
): Promise<OllamaProfile> {
  try {
    const profile = await prepareOllama(
      { ...PLACEHOLDER, model },
      ollamaFetch(transport, { signal }),
    );
    // The server answered the version probe as Ollama, so a missing answer here is the server's.
    if (!profile) throw new CustomApiError("incompatible");
    return profile;
  } catch (error) {
    if (signal?.aborted) throw new CustomApiError("cancelled");
    throw refusal(error);
  }
}

/**
 * A line that reads no pictures sends none: Chat Completions writes these
 * placeholders for them, and native chat keeps the same words.
 */
function withoutPictures(input: CustomGeneration): CustomGeneration["context"] {
  if (input.readsPictures) return input.context;
  return {
    ...input.context,
    messages: input.context.messages.map((message) => {
      if (typeof message.content === "string") return message;
      // i18n-exempt: served to the model, never shown
      const note = `(${message.role === "toolResult" ? "tool image" : "image"} omitted: model does not support images)`;
      return {
        ...message,
        content: message.content.map((part) =>
          part.type === "image" ? { type: "text" as const, text: note } : part,
        ),
      } as typeof message;
    }),
  };
}

/** One generation on the native path, read the way `readCustomApiWithPi` reads a Pi reply. */
export async function readCustomApiWithOllama(
  transport: CustomApiTransport,
  input: CustomGeneration & { ollama: OllamaProfile },
  signal?: AbortSignal,
  onEvent?: (event: AssistantMessageEvent) => void,
  onSent?: (sent: { reasoning: boolean }) => void,
): Promise<AssistantMessage> {
  const output = Math.min(input.maxOutput ?? input.limits.output, input.limits.output);
  let refused: CustomApiError | undefined;
  const model = customPiModel(input);
  const pictureBytes = customPictureBytes(input);
  // Native chat keeps the model's own thinking default and takes no level.
  onSent?.({ reasoning: false });
  const stream = ollamaStream(
    { ...PLACEHOLDER, model: input.model },
    input.ollama,
    ollamaFetch(transport, {
      context: input.limits.context,
      pictureBytes,
      remember: (error) => {
        refused ??= error;
      },
    }),
  )(model, withoutPictures(input), {
    maxTokens: output,
    signal,
    timeoutMs: PI_TIMEOUT_MS,
    // Pi merges samplingParams into a Chat Completions body itself; native chat takes the same names under `options`, where the window and output limit stay last.
    onPayload: (payload) => {
      const sampling = (model as { samplingParams?: Record<string, unknown> }).samplingParams;
      if (!sampling) return undefined;
      const body = payload as { options: Record<string, unknown> };
      return { ...body, options: { ...sampling, ...body.options } };
    },
  });
  const events: AssistantMessageEvent[] = [];
  for await (const event of stream) events.push(event);
  const message = await stream.result();
  if (signal?.aborted) throw new CustomApiError("cancelled");
  if (refused) throw refused;
  if (message.stopReason === "aborted") throw new CustomApiError("cancelled");
  if (message.stopReason === "error" || message.stopReason === "pending") {
    // An oversized prompt is refused, never cut: the session compacts and retries on this.
    if (isContextOverflow(message)) throw new CustomApiError("context-limit");
    if (!endedOutOfRoom(message)) throw new CustomApiError("malformed");
    // ollamaStream ends a reply on its length limit with an error naming it: a length stop, as the Pi path reports it.
    message.stopReason = "length";
    delete message.errorMessage;
    const last = events.at(-1);
    if (last?.type === "error") events.splice(-1, 1, { type: "done", reason: "length", message });
  }
  validateReply(message, input);
  transport.assertSafeOutput([message]);
  // The ledger prices a reply from the line's rates; a count Ollama left out stays unknown, not free.
  restoreUnknownUsage(
    message.usage,
    model,
    (reportedCountsOf(message) ?? reportedCounts()).present,
    message.stopReason === "length",
  );
  for (const event of events) onEvent?.(event);
  return message;
}
