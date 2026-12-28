import { AcpError, isRecord } from "../acp/acpConnection";

/**
 * OpenCode's free-limit error, as the program answers a prompt:
 * JSON-RPC error data `{ errorName: "provider.free-limit", status: 429, retryAfterMs }`.
 * The model is the one the session had set; the error does not name it.
 */
export function freeLimitResetAt(error: unknown, now: number): number | undefined {
  if (!(error instanceof AcpError) || !isRecord(error.data)) return undefined;
  if (error.data.errorName !== "provider.free-limit" || error.data.status !== 429) return undefined;
  const wait = error.data.retryAfterMs;
  if (typeof wait !== "number" || !Number.isFinite(wait) || wait < 0) return undefined;
  return now + wait;
}
