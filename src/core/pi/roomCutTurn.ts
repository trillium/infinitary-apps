import type { ObservedRequest } from "./piEvents";
import { rememberReportedCounts, reportedCountsOf } from "./usagePresence";

/**
 * The failure a reply cut for lack of room becomes. Pi's `isContextOverflow`
 * reads it as the context limit, so the turn is held while Pi summarizes and
 * retries, as a provider's own overflow error is.
 */
// i18n-exempt: a turn's failure text; a person reads the catalog's conversation-full line or the first mate's recovery note for it
export const ROOM_CUT_TEXT =
  "The reply was cut short because this request exceeds the context window.";

/**
 * A turn whose reply stopped for length on a request Pi's clamp trimmed for
 * lack of room (`ObservedRequest.trimmed`) ends as the context limit: a copy
 * of its turn_end carrying `ROOM_CUT_TEXT` and none of the cut words. A
 * custom connection raises the same limit itself (`readCustomApiWithPi`).
 * Pi's own message is not touched, so its summary and retry run as before.
 * The turn's request is the one whose final message is this turn's, found
 * by its timestamp; any other event passes as it came.
 */
export function roomCutTurn(event: unknown, requests: readonly ObservedRequest[]): unknown {
  if (!event || typeof event !== "object") return event;
  const typed = event as { type?: unknown; message?: unknown };
  if (typed.type !== "turn_end" || !typed.message || typeof typed.message !== "object") {
    return event;
  }
  const message = typed.message as { stopReason?: unknown; timestamp?: unknown };
  if (message.stopReason !== "length") return event;
  const request = requests.findLast(
    (sent) =>
      sent.summary !== true &&
      (sent.message as { timestamp?: unknown } | undefined)?.timestamp === message.timestamp,
  );
  if (!request?.trimmed) return event;
  const rewritten = { ...message, stopReason: "error", errorMessage: ROOM_CUT_TEXT, content: [] };
  // The copy keeps what the provider reported, so the attempt's usage is still measured.
  const reported = reportedCountsOf(message);
  if (reported) rememberReportedCounts(rewritten, reported);
  return { ...typed, message: rewritten };
}
